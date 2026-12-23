import Link from '@/components/link';
import { CalendarRange, GraduationCap } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { KIND_INFO, LEARNING_COLUMNS, PLAN_COLORS, eventDates, type LearningEvent } from '@/lib/learning';
import { addDays } from '@/lib/time';
import { UniLogo, type UniBrief } from './uni-tag';

const DAY = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });

// Відмічені в чек-листах заходи (навчання, кар’єрні заходи, графіки вузів), що йдуть цього тижня — смугою над календарем
export async function LearningWeek({ supabase, week, userId, team }: { supabase: SupabaseClient; week: string; userId: string; team: boolean }) {
  const end = addDays(week, 6);
  const { data: planData } = await supabase.rpc('learning_plan');
  const plan = ((planData ?? []) as { event_id: string; user_id: string; full_name: string }[]).filter((p) => team || p.user_id === userId);
  const names = new Map<string, string[]>();
  for (const p of plan) names.set(p.event_id, [...(names.get(p.event_id) ?? []), p.full_name]);
  if (!names.size) return null;
  const { data } = await supabase
    .from('learning_events')
    .select(`${LEARNING_COLUMNS}, universities(id, short_name, name, logo_path, logo_updated_at)`)
    .in('id', [...names.keys()])
    .not('starts_on', 'is', null)
    .lte('starts_on', end)
    .order('starts_on');
  type Row = LearningEvent & { universities: UniBrief | null };
  const events = ((data ?? []) as unknown as Row[]).filter((e) => (e.ends_on ?? e.starts_on)! >= week);
  if (!events.length) return null;
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const col = (d: string) => Math.max(0, days.indexOf(d < week ? week : d > end ? end : d)) + 1;

  return (
    <section className="mb-4 rounded-3xl bg-white p-4 shadow-card md:p-5" aria-label="Заходи і навчання цього тижня">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-sm font-bold text-ink">
          <GraduationCap className="h-4 w-4 text-accent-strong" aria-hidden /> Заходи і навчання цього тижня{team ? ' (команда)' : ''}
        </h2>
        <Link href="/learning/plan" className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-strong transition hover:-translate-y-0.5">
          <CalendarRange className="h-4 w-4" aria-hidden /> План на пів року
        </Link>
      </div>
      <div className="grid grid-cols-7 gap-1 max-md:hidden">
        {days.map((d) => (
          <span key={d} className="px-1 text-xs font-semibold capitalize text-ink-soft">
            {DAY.format(new Date(`${d}T00:00:00Z`))}
          </span>
        ))}
        {events.map((e, i) => (
          <Link
            key={e.id}
            href={`/learning/item/${e.id}`}
            title={`${e.title}\n${eventDates(e)}${names.get(e.id) ? `\n${names.get(e.id)!.join(', ')}` : ''}`}
            style={{ gridColumn: `${col(e.starts_on!)} / ${col(e.ends_on ?? e.starts_on!) + 1}`, background: PLAN_COLORS[i % PLAN_COLORS.length] }}
            className="flex min-w-0 items-center gap-1.5 truncate rounded-lg px-2 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:-translate-y-0.5"
          >
            {e.universities && <UniLogo uni={e.universities} size={18} className="ring-0" />}
            <span className="truncate">
              {e.title}
              <span className="font-normal opacity-90">
                {' · '}
                {e.universities ? e.universities.short_name || e.universities.name : KIND_INFO[e.kind].task}
                {team && names.get(e.id) ? ` · ${names.get(e.id)!.join(', ')}` : ''}
              </span>
            </span>
          </Link>
        ))}
      </div>
      <ul className="space-y-2 md:hidden">
        {events.map((e, i) => (
          <li key={e.id} className="flex items-start gap-2 text-sm">
            <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PLAN_COLORS[i % PLAN_COLORS.length] }} aria-hidden />
            <Link href={`/learning/item/${e.id}`} className="min-w-0">
              <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                {e.universities && <UniLogo uni={e.universities} size={18} />}
                {e.title}
              </span>
              <span className="block text-xs text-ink-soft">
                {eventDates(e)} · {e.universities ? e.universities.short_name || e.universities.name : KIND_INFO[e.kind].task}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
