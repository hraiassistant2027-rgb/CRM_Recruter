import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { foundEventSchema, type FoundEvent, type LearningKind } from '@/lib/learning';
import { learningModel } from '@/lib/learning-scan';
import { todayKyiv } from '@/lib/time';

// «Додати за посиланням»: користувач вставляє посилання, Claude відкриває сторінку (веб-завантаження Anthropic)
// і заповнює запис сам — захід або картку вузу.

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  client ??= new Anthropic({ timeout: 3 * 60_000, maxRetries: 1 });
  return client;
}

function supportsFallbacks(model: string): boolean {
  return /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model);
}

const S = (description: string) => ({ type: 'string', description });

const EVENT_TOOL: Anthropic.Beta.BetaTool = {
  name: 'save_event',
  description: 'Save the event described on the page.',
  input_schema: {
    type: 'object',
    properties: {
      title: S('Event name'),
      provider: S('Who organises / teaches it'),
      start_date: S('YYYY-MM-DD, empty if unknown'),
      end_date: S('YYYY-MM-DD for multi-day events, else empty'),
      dates_text: S('Dates in words when there is no exact date or for a series'),
      format: { type: 'string', enum: ['online', 'offline', 'hybrid'] },
      city: S('City for offline events'),
      price: S('Price as on the site, e.g. «Безкоштовно», «2 500 грн»'),
      is_free: { type: 'boolean' },
      url: S('Official event page URL (the given link unless the page points to a better registration page)'),
      region: { type: 'string', enum: ['ua', 'intl'] },
      topic: S('Short topic in Ukrainian'),
      summary: S('One or two sentences in Ukrainian: what it is and why it is useful'),
      university: S('University or college that holds / hosts the event, if any'),
      item_type: { type: 'string', enum: ['event', 'course', 'research', 'case', 'template', 'tool', 'article'], description: 'event — conference/webinar/training; course; research; case; template (template, checklist); tool; article (methodology, article)' },
      published_date: S('YYYY-MM-DD publication date for materials (articles, research, cases)'),
      value: S('Практична цінність для HR-департаменту KAN Development, 1–2 речення українською'),
    },
    required: ['title', 'format', 'region'],
  },
};

const UNIVERSITY_TOOL: Anthropic.Beta.BetaTool = {
  name: 'save_university',
  description: 'Save the university / college card from the page.',
  input_schema: {
    type: 'object',
    properties: {
      name: S('Full official name in Ukrainian'),
      short_name: S('Common abbreviation, e.g. КНУБА, КПІ'),
      city: S('City'),
      website: S('Main website URL (https://…)'),
      description: S('2–4 sentences in Ukrainian: what kind of institution, main faculties/specialities, anything useful for an employer (career centre, internships)'),
      photo_url: S('Direct URL of a photo of the building / campus or the og:image of the site (https://…, jpg/png/webp), if seen'),
      contacts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            full_name: S('Person full name, or the department name if no person is given (e.g. «Центр кар’єри»)'),
            position: S('Position / department'),
            phone: S('Phone as written'),
            email: S('Email'),
            note: S('Short note, e.g. office hours'),
          },
          required: ['full_name'],
        },
      },
    },
    required: ['name'],
  },
};

export class ImportError extends Error {}

async function extract(url: string, tool: Anthropic.Beta.BetaTool, task: string): Promise<Record<string, unknown>> {
  if (!(process.env.ANTHROPIC_API_KEY ?? '').trim()) throw new ImportError('Автозаповнення не підключено: на сервері немає ключа ANTHROPIC_API_KEY.');
  const model = learningModel();
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: 'user',
      content: `Today (Kyiv): ${todayKyiv()}.\nLink: ${url}\n\n${task}\nOpen the link with web_fetch (you may open one or two more pages of the same site linked from it, e.g. the contacts or main page). Use only facts from the pages; never invent names, phones, dates or prices — leave unknown fields empty. Then call ${tool.name} once.`,
    },
  ];
  let container: string | undefined;
  try {
    for (let turn = 0; turn < 4; turn++) {
      const res = await anthropic().beta.messages.create({
        model,
        max_tokens: 8000,
        system: 'You fill records in a Ukrainian recruiting CRM from web pages. Write text fields in Ukrainian.',
        tools: [{ type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 3 }, tool],
        tool_choice: { type: 'auto' },
        messages,
        output_config: { effort: 'low' },
        ...(container ? { container } : {}),
        ...(supportsFallbacks(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      });
      if (res.container?.id) container = res.container.id;
      const call = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use' && b.name === tool.name);
      if (call) return (call.input ?? {}) as Record<string, unknown>;
      if (res.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: res.content });
    }
  } catch (e) {
    if (e instanceof Anthropic.APIError) console.error('[link-import] Claude API error', e.status, e.message);
    else console.error('[link-import] error', e);
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new ImportError('Ключ ANTHROPIC_API_KEY не підходить.');
    if (e instanceof Anthropic.RateLimitError) throw new ImportError('Забагато запитів до AI. Спробуйте за хвилину.');
    throw new ImportError('Не вдалося прочитати сторінку. Спробуйте ще раз або заповніть вручну.');
  }
  throw new ImportError('Не вдалося розібрати сторінку. Перевірте посилання або заповніть вручну.');
}

export async function eventFromLink(url: string, kind: LearningKind): Promise<FoundEvent> {
  const input = await extract(
    url,
    EVENT_TOOL,
    kind === 'career'
      ? 'The page describes a career event: a university career day, job fair, vacancy exhibition or meeting with students/graduates. Extract it.'
      : 'The page describes something useful for an HR / recruiting team: an event (conference, webinar, training), a course, or a material (research, trend report, case, methodology, template, checklist, tool). Extract it.',
  );
  const parsed = foundEventSchema.safeParse({ ...input, url: typeof input.url === 'string' && /^https?:\/\//.test(input.url) ? input.url : url });
  if (!parsed.success) throw new ImportError('На сторінці не знайшлося заходу. Перевірте посилання або заповніть вручну.');
  return parsed.data;
}

export type UniversityDraft = {
  name: string;
  short_name: string | null;
  city: string | null;
  website: string | null;
  description: string | null;
  photo_url: string | null;
  contacts: { full_name: string; position: string | null; phone: string | null; email: string | null; note: string | null }[];
};

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const link = (v: unknown): string | null => {
  const s = str(v, 500);
  return s && /^https?:\/\/[^\s]+$/.test(s) ? s : null;
};

// Чистимо те, що повернула модель: обрізаємо довжини, відкидаємо невалідні посилання й email
export function cleanUniversity(input: Record<string, unknown>, url: string): UniversityDraft | null {
  const name = str(input.name, 300);
  if (!name || name.length < 2) return null;
  const contacts = (Array.isArray(input.contacts) ? input.contacts : [])
    .flatMap((c) => {
      if (!c || typeof c !== 'object') return [];
      const r = c as Record<string, unknown>;
      const full_name = str(r.full_name, 200);
      if (!full_name || full_name.length < 2) return [];
      const email = str(r.email, 200);
      return [{ full_name, position: str(r.position, 200), phone: str(r.phone, 50), email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null, note: str(r.note, 1000) }];
    })
    .slice(0, 20);
  return {
    name,
    short_name: str(input.short_name, 50),
    city: str(input.city, 100),
    website: link(input.website) ?? new URL(url).origin,
    description: str(input.description, 4000),
    photo_url: link(input.photo_url),
    contacts,
  };
}

export async function universityFromLink(url: string): Promise<UniversityDraft> {
  const input = await extract(
    url,
    UNIVERSITY_TOOL,
    'The page belongs to a university, college or lyceum (often its contacts or career-centre page). Extract the institution card: name, abbreviation, city, website, short description, a photo URL and every contact person (name, position, phone, email).',
  );
  const draft = cleanUniversity(input, url);
  if (!draft) throw new ImportError('На сторінці не знайшлося назви навчального закладу. Перевірте посилання або заповніть вручну.');
  return draft;
}

// Перевіряємо за підписом файлу, що це справді зображення
export function sniffImage(b: Uint8Array): 'jpg' | 'png' | 'webp' | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  return null;
}

// Безпечне завантаження фото з чужого сайту: лише https, без локальних адрес, до 3 МБ, лише зображення
function isPublicHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.')) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':')) return false; // IP-адреси не приймаємо
  return true;
}

export async function downloadPhoto(url: string): Promise<{ bytes: Uint8Array; type: string } | null> {
  let current = url;
  for (let hop = 0; hop < 3; hop++) {
    let u: URL;
    try {
      u = new URL(current);
    } catch {
      return null;
    }
    if (u.protocol !== 'https:' || !isPublicHost(u.hostname)) return null;
    const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { Accept: 'image/jpeg,image/png,image/webp' } }).catch(() => null);
    if (!res) return null;
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return null;
      current = new URL(loc, u).toString();
      continue;
    }
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
    if (!res.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(type)) return null;
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > 3 * 1024 * 1024) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > 3 * 1024 * 1024 || bytes.length < 500 || !sniffImage(bytes)) return null;
    return { bytes, type };
  }
  return null;
}
