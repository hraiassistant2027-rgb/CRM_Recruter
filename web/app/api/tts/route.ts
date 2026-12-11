import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { prepareSpeech } from '@/lib/assistant/speech';

// Хмарний український голос KIRA (Google Cloud Text-to-Speech). Браузерні голоси в Chrome на Windows
// українською часто немає — тоді Chrome читає текст англійським голосом («ламана мова»).
// Ключ лише на сервері: GOOGLE_TTS_API_KEY. Голос — GOOGLE_TTS_VOICE (за замовчуванням uk-UA-Wavenet-A).
const KEY = () => process.env.GOOGLE_TTS_API_KEY?.trim() || '';
const VOICE = () => process.env.GOOGLE_TTS_VOICE?.trim() || 'uk-UA-Wavenet-A';

// Зрозуміле пояснення помилки Google для адміністратора (показується в панелі KIRA)
function explain(status: number, detail: string): string {
  const d = detail.toLowerCase();
  if (status === 0) return 'немає зв\'язку з Google.';
  if (d.includes('api key not valid') || d.includes('api_key_invalid')) return 'ключ GOOGLE_TTS_API_KEY недійсний — перевірте, що скопійовано весь ключ без пробілів.';
  if (d.includes('has not been used') || d.includes('is disabled') || d.includes('service_disabled'))
    return 'у Google Cloud не ввімкнено «Cloud Text-to-Speech API» для проєкту цього ключа — увімкніть його і зачекайте 5 хвилин.';
  if (d.includes('billing')) return 'у проєкті Google Cloud не підключено оплату (Billing) — без неї Google не дає голос, навіть безкоштовний обсяг.';
  if (d.includes('api_key_service_blocked') || d.includes('are blocked')) return 'ключ обмежено іншими API — у налаштуваннях ключа дозвольте «Cloud Text-to-Speech API».';
  if (d.includes('referer') || d.includes('referrer') || d.includes('ip address')) return 'ключ обмежено за сайтом/IP — зніміть обмеження «Websites» або «IP» у налаштуваннях ключа.';
  if (d.includes('voice') && (d.includes('not exist') || d.includes('invalid'))) return 'голос GOOGLE_TTS_VOICE не існує — приберіть цю змінну на Render.';
  if (status === 429) return 'перевищено ліміт запитів Google, спробуйте пізніше.';
  return `Google відповів помилкою ${status}.`;
}

async function signedIn() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return !!data?.claims?.sub;
}

// Чи підключений хмарний голос
export async function GET() {
  if (!(await signedIn())) return NextResponse.json({ enabled: false }, { status: 401 });
  return NextResponse.json({ enabled: !!KEY(), voice: KEY() ? VOICE() : null });
}

// Озвучити текст → MP3
export async function POST(req: NextRequest) {
  if (!(await signedIn())) return new NextResponse(null, { status: 401 });
  const key = KEY();
  if (!key) return new NextResponse(null, { status: 404 });
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const raw = typeof body?.text === 'string' ? body.text.slice(0, 1500) : '';
  if (!raw.trim()) return new NextResponse(null, { status: 400 });
  // Дати, час і абревіатури — словами (без знаків наголосу: хмарний голос ставить наголоси сам)
  const text = prepareSpeech(raw);
  const voice = VOICE();
  const res = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: 'uk-UA', name: voice },
      audioConfig: { audioEncoding: 'MP3', speakingRate: 1.05 },
    }),
  }).catch(() => null);
  if (!res?.ok) {
    const detail = res ? (await res.text().catch(() => '')).slice(0, 500) : 'network';
    console.error('[KIRA] TTS error', res?.status, detail);
    return NextResponse.json({ error: explain(res?.status ?? 0, detail) }, { status: 502 });
  }
  const json = (await res.json()) as { audioContent?: string };
  if (!json.audioContent) return new NextResponse(null, { status: 502 });
  return new NextResponse(Buffer.from(json.audioContent, 'base64'), {
    headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
  });
}
