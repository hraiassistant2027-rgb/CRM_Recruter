import Link from '@/components/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CalendarDays, FolderKanban, GraduationCap, Paperclip, Users } from 'lucide-react';
import { eventDates } from '@/lib/learning';
import type { GrowthProject } from '@/lib/projects';
import { UniTag, type UniBrief } from './uni-tag';

export type ProjectStats = { people: string[]; materials: number; students: number };

// Учасники, кількість матеріалів і студентів-контактів для списку проєктів
export async function projectStats(supabase: SupabaseClient, projects: GrowthProject[]): Promise<Map<string, ProjectStats>> {
  const out = new Map<string, ProjectStats>();
  if (!projects.length) return out;
  const ids = projects.map((p) => p.id);
  const peopleIds = [...new Set(projects.flatMap((p) => p.participant_ids))];
  const labels = [...new Set(projects.map((p) => p.student_event).filter((x): x is string => !!x))];
  const [{ data: mats }, { data: profs }, ...counts] = await Promise.all([
    supabase.from('learning_materials').select('project_id').in('project_id', ids),
    peopleIds.length ? supabase.from('profiles').select('id, full_name').in('id', peopleIds) : Promise.resolve({ data: [] }),
    ...labels.map((l) => supabase.from('students').select('id', { count: 'exact', head: true }).eq('event', l).is('deleted_at', null)),
  ]);
  const name = new Map(((profs ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const byLabel = new Map(labels.map((l, i) => [l, (counts[i] as { count: number | null }).count ?? 0]));
  for (const p of projects)
    out.set(p.id, {
      people: p.participant_ids.map((i) => name.get(i)).filter((x): x is string => !!x),
      materials: ((mats ?? []) as { project_id: string }[]).filter((m) => m.project_id === p.id).length,
      students: p.student_event ? (byLabel.get(p.student_event) ?? 0) : 0,
    });
  return out;
}

export const studentsHref = (label: string) => `/students?event=${encodeURIComponent(label)}`;

// Картка проєкту: дати, назва, вуз, учасники, матеріали, студенти-контакти (цифра веде в «Студенти»)
export function ProjectCard({ p, stats, uni, eventTitle }: { p: GrowthProject; stats?: ProjectStats; uni?: UniBrief | null; eventTitle?: string | null }) {
  const s = stats ?? { people: [], materials: 0, students: 0 };
  const people = [...s.people, ...(p.participants_note ? [p.participants_note] : [])];
  return (
    <article className="flex flex-col gap-3 rounded-3xl bg-white p-5 shadow-card transition duration-200 hover:-translate-y-1 hover:shadow-lg">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-soft text-accent-strong">
          <FolderKanban className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <Link href={`/growth-projects/${p.id}`} className="text-base font-bold leading-snug text-ink hover:text-accent-strong hover:underline">
            {p.title}
          </Link>
          <p className="mt-0.5 inline-flex items-center gap-1.5 text-sm text-ink-soft">
            <CalendarDays className="h-4 w-4" aria-hidden />
            {p.starts_on ? eventDates({ starts_on: p.starts_on, ends_on: p.ends_on, dates_text: null }) : 'Дату не вказано'}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {uni && <UniTag uni={uni} />}
        {eventTitle && p.event_id && (
          <Link href={`/learning/item/${p.event_id}`} className="truncate rounded-full bg-panel px-2.5 py-0.5 text-xs font-semibold text-ink-soft hover:text-ink">
            {eventTitle}
          </Link>
        )}
      </div>
      {people.length > 0 && (
        <p className="inline-flex items-start gap-1.5 text-sm text-ink">
          <Users className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft" aria-hidden /> {people.join(', ')}
        </p>
      )}
      <div className="mt-auto flex items-center gap-3 border-t border-line pt-3 text-sm">
        <Link href={`/growth-projects/${p.id}`} className="inline-flex items-center gap-1.5 font-semibold text-ink-soft hover:text-ink">
          <Paperclip className="h-4 w-4" aria-hidden /> Матеріали: {s.materials}
        </Link>
        {p.student_event ? (
          <Link
            href={studentsHref(p.student_event)}
            title={`Студенти з позначкою «${p.student_event}»`}
            className="ml-auto inline-flex items-center gap-2 rounded-xl bg-accent/10 px-3 py-1.5 font-semibold text-accent-strong transition hover:-translate-y-0.5 hover:bg-accent/20"
          >
            <GraduationCap className="h-4 w-4" aria-hidden />
            <span className="text-lg font-bold tabular-nums">{s.students}</span> студентів
          </Link>
        ) : (
          <span className="ml-auto text-xs text-ink-soft">Студентів: —</span>
        )}
      </div>
    </article>
  );
}
