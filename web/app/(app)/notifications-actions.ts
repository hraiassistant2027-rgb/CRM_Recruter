'use server';
import { revalidatePath } from 'next/cache';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { processAdaptation } from '@/lib/adaptation-job';
import { backfillCandidatePhotos } from '@/lib/candidate-photo';

export type Notice = { id: string; kind: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null };

// Список сповіщень користувача; заодно — створення нагадувань про «завислих» кандидатів
export async function loadNotifications(generate = false): Promise<{ items: Notice[]; unread: number }> {
  await requireSession();
  const supabase = await createClient();
  if (generate) {
    await supabase.rpc('generate_stuck_reminders');
    await processAdaptation().catch((e) => console.error('adaptation job', e));
    await backfillCandidatePhotos(5).catch((e) => console.error('photo backfill', e));
  }
  const [{ data }, { count }] = await Promise.all([
    supabase.from('notifications').select('id, kind, title, body, link, created_at, read_at').order('created_at', { ascending: false }).limit(30),
    supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null),
  ]);
  return { items: (data ?? []) as Notice[], unread: count ?? 0 };
}

export async function markNotificationsRead(ids: string[] | 'all'): Promise<void> {
  await requireSession();
  const supabase = await createClient();
  let q = supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
  if (ids !== 'all') {
    const valid = ids.filter((i) => uuidSchema.safeParse(i).success).slice(0, 100);
    if (!valid.length) return;
    q = q.in('id', valid);
  }
  await q;
}

export async function clearNotifications(): Promise<void> {
  await requireSession();
  const supabase = await createClient();
  await supabase.from('notifications').delete().not('read_at', 'is', null);
  revalidatePath('/');
}
