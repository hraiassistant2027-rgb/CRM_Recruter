import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { translateError } from '@/lib/errors';
import { Alert, Card, PageHeader } from '@/components/ui';
import { PROJECT_COLUMNS, type GrowthProject } from '@/lib/projects';
import { ProjectCard, projectStats } from '@/components/project-card';
import { ProjectForm } from './client';
import { projectOptions } from './options';

export const metadata: Metadata = { title: 'Проєкти участі' };

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v) ?? '';
};

// «Проєкти участі»: дні кар’єри, ярмарки, навчання, у яких брала участь команда, — з матеріалами і студентами-контактами
export default async function GrowthProjectsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireSession();
  const sp = await searchParams;
  const uniFilter = one(sp, 'university');
  const supabase = await createClient();
  let q = supabase.from('growth_projects').select(PROJECT_COLUMNS).order('starts_on', { ascending: false, nullsFirst: false }).limit(500);
  if (/^[0-9a-f-]{36}$/i.test(uniFilter)) q = q.eq('university_id', uniFilter);
  const [{ data, error }, opts] = await Promise.all([q, projectOptions(supabase)]);
  const projects = (data ?? []) as GrowthProject[];
  const stats = await projectStats(supabase, projects);
  const uniById = new Map(opts.unis.map((u) => [u.id, u]));
  const ev = opts.events.find((e) => e.id === one(sp, 'event'));
  const openNew = one(sp, 'new') === '1' || projects.length === 0;

  return (
    <div className="page-in space-y-5">
      <PageHeader
        title="Проєкти участі"
        description="Дні кар’єри, ярмарки вакансій, лекції у вузах і навчання, у яких брала участь команда: дати, учасники, усі розроблені матеріали і скільки студентів внесли в базу «Студенти»."
      />
      {error && <Alert>{translateError(error)}</Alert>}
      {uniFilter && uniById.has(uniFilter) && (
        <p className="text-sm text-ink-soft">
          Показано проєкти вузу <b className="text-ink">{uniById.get(uniFilter)!.name}</b>.{' '}
          <a href="/growth-projects" className="font-semibold text-accent-strong hover:underline">
            Усі проєкти
          </a>
        </p>
      )}
      <details className="rounded-3xl bg-white p-5 shadow-card" open={openNew}>
        <summary className="cursor-pointer select-none text-base font-semibold text-ink">Новий проєкт</summary>
        <div className="mt-4">
          <ProjectForm
            universities={opts.universities}
            events={opts.events}
            people={opts.people}
            defaults={{ university_id: one(sp, 'university') || undefined, event_id: ev?.id, title: ev ? ev.label.split(' — ')[0] : undefined }}
          />
        </div>
      </details>
      {projects.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-soft">Ще немає проєктів. Створіть перший — і додайте до нього презентації, анкети, фото та інші матеріали.</p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => (
            <ProjectCard key={p.id} p={p} stats={stats.get(p.id)} uni={p.university_id ? uniById.get(p.university_id) : null} eventTitle={p.event_id ? opts.eventTitle.get(p.event_id) : null} />
          ))}
        </div>
      )}
    </div>
  );
}
