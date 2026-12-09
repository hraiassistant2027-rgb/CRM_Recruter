import 'server-only';
import { createECDH, createHmac } from 'node:crypto';
import webpush from 'web-push';
import { appUrl, secretKey } from '@/lib/env';
import { KIND_LABELS } from '@/lib/interviews';
import { taskWhen } from '@/lib/tasks';
import { formatInterviewDate, formatTime } from '@/lib/time';

// Ключі VAPID (ними сервер підписує push-повідомлення).
// Якщо не задано VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY — виводимо їх із секретного ключа Supabase,
// щоб не налаштовувати нічого додатково. Після зміни секретного ключа пристрої переп'ідпишуться самі.
let cached: { publicKey: string; privateKey: string } | null = null;
export function vapidKeys(): { publicKey: string; privateKey: string } {
  if (cached) return cached;
  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPub && envPriv) return (cached = { publicKey: envPub, privateKey: envPriv });
  for (let i = 0; ; i++) {
    const priv = createHmac('sha256', secretKey()).update(`kan-talent/vapid/v1/${i}`).digest();
    try {
      const ecdh = createECDH('prime256v1');
      ecdh.setPrivateKey(priv);
      return (cached = { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: priv.toString('base64url') });
    } catch {
      // ключ поза допустимим діапазоном кривої (практично неможливо) — беремо наступний
    }
  }
}

export function pushConfigured(): boolean {
  try {
    vapidKeys();
    return true;
  } catch {
    return false;
  }
}

function subject(): string {
  const env = process.env.VAPID_SUBJECT?.trim();
  if (env) return env;
  const url = appUrl();
  return url.startsWith('https://') ? url : 'mailto:noreply@kan-talent.app';
}

export type PushPayload = { title: string; body: string; url: string; tag: string };
export type PushSub = { id: string; endpoint: string; p256dh: string; auth: string };

// Надіслати одне повідомлення на один пристрій. 'gone' — підписка більше не діє (видалити).
export async function sendPush(sub: PushSub, payload: PushPayload): Promise<'ok' | 'gone' | 'error'> {
  const { publicKey, privateKey } = vapidKeys();
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), {
      vapidDetails: { subject: subject(), publicKey, privateKey },
      TTL: 30 * 60, // через пів години нагадування вже неактуальне
      urgency: 'high',
    });
    return 'ok';
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    // 404/410 — пристрій відписався; 403 — підписка створена з іншим ключем VAPID
    if (code === 404 || code === 410 || code === 403) return 'gone';
    console.error('push send', code, (e as Error).message);
    return 'error';
  }
}

export type DueRow = {
  user_id: string;
  key: string;
  source: 'task' | 'meeting';
  kind: string | null;
  ref_id: string;
  body: string | null;
  due_date: string | null;
  due_at: string | null;
  starts_at: string | null;
  candidate_id: string | null;
  candidate_name: string | null;
  phone: string | null;
  vacancy_title: string | null;
  meet_link: string | null;
  location: string | null;
};

// Текст сповіщення — як у вікні нагадування в CRM. Тег той самий, тож сповіщення не дублюються.
export function payloadOf(r: DueRow): PushPayload {
  if (r.source === 'task') {
    const when = taskWhen({ due_date: r.due_date, due_at: r.due_at });
    return {
      title: 'Нагадування про задачу',
      body: [when, r.body].filter(Boolean).join('\n'),
      url: `/tasks?edit=${r.ref_id}`,
      tag: `kt-t:${r.ref_id}`,
    };
  }
  const kind = r.kind ?? 'other';
  const when = r.starts_at ? `${formatInterviewDate(r.starts_at)}, ${formatTime(r.starts_at)}` : null;
  const details = [r.candidate_name, r.vacancy_title, kind === 'call' || kind === 'phone' ? r.phone : null, r.meet_link ? 'Google Meet' : r.location]
    .filter(Boolean)
    .join(' · ');
  return {
    title: KIND_LABELS[kind] ?? 'Зустріч',
    body: [when, details].filter(Boolean).join('\n'),
    url: r.candidate_id ? `/candidates/${r.candidate_id}` : '/calendar',
    tag: `kt-m:${r.ref_id}`,
  };
}
