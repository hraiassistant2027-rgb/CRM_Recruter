import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { payloadOf, sendPush, type DueRow, type PushSub } from '@/lib/push';

export const dynamic = 'force-dynamic';

// Розсилка push-нагадувань. Викликає база (pg_cron щохвилини, лише коли є що надіслати) з секретним токеном.
// Кожне нагадування база віддає рівно один раз, тож повторний виклик нічого не дублює.
export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!token) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const admin = createAdminClient();
  const { data, error } = await admin.rpc('push_claim_due', { p_token: token });
  if (error) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const due = (data ?? []) as DueRow[];
  if (!due.length) return NextResponse.json({ sent: 0 });

  const users = [...new Set(due.map((d) => d.user_id))];
  const { data: subs } = await admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', users);
  const byUser = new Map<string, PushSub[]>();
  for (const s of (subs ?? []) as (PushSub & { user_id: string })[]) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);

  const gone = new Set<string>();
  const ok = new Set<string>();
  await Promise.all(
    due.flatMap((d) =>
      (byUser.get(d.user_id) ?? []).map(async (s) => {
        const r = await sendPush(s, payloadOf(d));
        if (r === 'gone') gone.add(s.id);
        if (r === 'ok') ok.add(s.id);
      }),
    ),
  );
  if (gone.size) await admin.from('push_subscriptions').delete().in('id', [...gone]);
  if (ok.size) await admin.from('push_subscriptions').update({ last_ok_at: new Date().toISOString() }).in('id', [...ok]);
  return NextResponse.json({ sent: ok.size, removed: gone.size });
}
