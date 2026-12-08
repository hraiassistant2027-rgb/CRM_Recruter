'use server';
import { revalidatePath } from 'next/cache';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { INTERVIEW_COLUMNS, KIND_LABELS, type InterviewRow } from '@/lib/interviews';
import { meetingRemindAt, type Reminder } from '@/lib/reminders';
import { upcomingReminders } from '@/app/(app)/tasks/actions';
import { taskWhen } from '@/lib/tasks';
import { formatInterviewDate, formatTime } from '@/lib/time';

type Row = InterviewRow & {
  applications: {
    candidate_id: string;
    recruiter_id: string | null;
    candidates: { full_name: string; phone: string | null } | { full_name: string; phone: string | null }[] | null;
    vacancies: { title: string } | { title: string }[] | null;
  } | null;
};
type Ack = { interview_id: string; starts_at: string; snooze_until: string | null; dismissed_at: string | null };
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const sameTime = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime();

// Зустрічі, співбесіди й дзвінки найближчих годин, за які відповідає користувач
async function meetingReminders(userId: string): Promise<Reminder[]> {
  const supabase = await createClient();
  const now = Date.now();
  const { data } = await supabase
    .from('interviews')
    .select(`${INTERVIEW_COLUMNS}, applications(candidate_id, recruiter_id, candidates(full_name, phone), vacancies(title))`)
    .in('status', ['scheduled', 'rescheduled'])
    .gte('starts_at', new Date(now - 60 * 60_000).toISOString())
    .lte('starts_at', new Date(now + 3 * 60 * 60_000).toISOString())
    .order('starts_at')
    .limit(200);
  const rows = (data ?? []) as unknown as Row[];
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [{ data: parts }, { data: acks }] = await Promise.all([
    supabase.from('interview_participants').select('interview_id').eq('user_id', userId).in('interview_id', ids),
    supabase.from('interview_reminders').select('interview_id, starts_at, snooze_until, dismissed_at').in('interview_id', ids),
  ]);
  const mineAsParticipant = new Set(((parts ?? []) as { interview_id: string }[]).map((p) => p.interview_id));
  const ackOf = new Map(((acks ?? []) as Ack[]).map((a) => [a.interview_id, a]));

  return rows.flatMap((r) => {
    const responsible = r.organizer_id === userId || r.applications?.recruiter_id === userId || mineAsParticipant.has(r.id);
    if (!responsible) return [];
    // Відповідь стосується лише того часу, на який зустріч була призначена
    const ack = ackOf.get(r.id);
    const current = ack && sameTime(ack.starts_at, r.starts_at) ? ack : null;
    if (current?.dismissed_at) return [];
    const remindAt = current?.snooze_until ?? meetingRemindAt(r.kind, r.starts_at).toISOString();
    const cand = one(r.applications?.candidates);
    const vacancy = one(r.applications?.vacancies)?.title;
    const details = [cand?.full_name, vacancy, r.kind === 'call' || r.kind === 'phone' ? cand?.phone : null, r.meet_link ? 'Google Meet' : r.location]
      .filter(Boolean)
      .join(' · ');
    return [
      {
        key: `m:${r.id}`,
        source: 'meeting' as const,
        id: r.id,
        title: KIND_LABELS[r.kind] ?? 'Зустріч',
        body: details,
        when: `${formatInterviewDate(r.starts_at)}, ${formatTime(r.starts_at)}`,
        remind_at: remindAt,
        starts_at: r.starts_at,
        link: r.applications?.candidate_id ? `/candidates/${r.applications.candidate_id}` : '/calendar',
        meet_link: r.meet_link,
      },
    ];
  });
}

// Усі нагадування користувача: особисті задачі + зустрічі, співбесіди й дзвінки
export async function loadReminders(): Promise<Reminder[]> {
  const session = await requireSession();
  const [tasks, meetings] = await Promise.all([
    upcomingReminders().catch(() => []),
    meetingReminders(session.userId).catch((e) => {
      console.error('meeting reminders', e);
      return [] as Reminder[];
    }),
  ]);
  const fromTasks: Reminder[] = tasks.map((t) => ({
    key: `t:${t.id}:${t.remind_at}`,
    source: 'task',
    id: t.id,
    title: 'Нагадування про задачу',
    body: t.body,
    when: taskWhen(t),
    remind_at: t.remind_at!,
    starts_at: null,
    link: `/tasks?edit=${t.id}`,
    meet_link: null,
  }));
  return [...fromTasks, ...meetings].sort((a, b) => a.remind_at.localeCompare(b.remind_at));
}

// «Зрозуміло» або «Нагадати пізніше» для зустрічі
export async function answerMeetingReminder(id: string, startsAt: string, action: 'ok' | 'snooze', minutes = 10): Promise<void> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success || Number.isNaN(Date.parse(startsAt))) return;
  const supabase = await createClient();
  const now = Date.now();
  await supabase.from('interview_reminders').upsert(
    {
      interview_id: id,
      starts_at: new Date(startsAt).toISOString(),
      snooze_until: action === 'snooze' ? new Date(now + Math.min(Math.max(minutes, 1), 1440) * 60_000).toISOString() : null,
      dismissed_at: action === 'ok' ? new Date(now).toISOString() : null,
    },
    { onConflict: 'user_id,interview_id' },
  );
  revalidatePath('/calendar');
}
