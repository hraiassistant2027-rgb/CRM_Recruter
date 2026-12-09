'use server';
import { z } from 'zod';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { appUrl } from '@/lib/env';
import { sendPush, type PushSub } from '@/lib/push';

const subSchema = z.object({
  endpoint: z.string().url().startsWith('https://').max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(4).max(100) }),
});

// Зберегти підписку цього пристрою на push-сповіщення
export async function savePushSubscription(sub: unknown, userAgent: string | null): Promise<{ error?: string }> {
  await requireSession();
  const parsed = subSchema.safeParse(sub);
  if (!parsed.success) return { error: 'Браузер повернув неправильну підписку.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('push_subscribe', {
    p_endpoint: parsed.data.endpoint,
    p_p256dh: parsed.data.keys.p256dh,
    p_auth: parsed.data.keys.auth,
    p_user_agent: userAgent?.slice(0, 300) ?? null,
  });
  if (error) return { error: 'Не вдалося зберегти підписку. Спробуйте ще раз.' };
  // Адреса сайту, на яку база щохвилини звертається, коли настав час нагадування
  await createAdminClient()
    .rpc('push_register_url', { p_url: appUrl() })
    .then(({ error: e }) => e && console.error('push_register_url', e.message));
  return {};
}

// Вимкнути сповіщення на цьому пристрої
export async function removePushSubscription(endpoint: string): Promise<void> {
  await requireSession();
  const supabase = await createClient();
  await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
}

// Перевірка: надіслати тестове сповіщення на всі пристрої користувача
export async function sendTestPush(): Promise<{ sent: number; error?: string }> {
  const session = await requireSession();
  const supabase = await createClient();
  const { data } = await supabase.from('push_subscriptions').select('id, endpoint, p256dh, auth');
  const subs = (data ?? []) as PushSub[];
  if (!subs.length) return { sent: 0, error: 'На жодному пристрої сповіщення ще не увімкнено.' };
  let sent = 0;
  const gone: string[] = [];
  for (const s of subs) {
    const r = await sendPush(s, {
      title: 'KAN Talent: перевірка',
      body: 'Сповіщення працюють. Так приходитимуть нагадування про задачі й співбесіди.',
      url: '/profile',
      tag: `kt-test:${session.userId}`,
    });
    if (r === 'ok') sent++;
    if (r === 'gone') gone.push(s.id);
  }
  if (gone.length) await supabase.from('push_subscriptions').delete().in('id', gone);
  return sent ? { sent } : { sent, error: 'Не вдалося надіслати. Вимкніть і знову увімкніть сповіщення.' };
}
