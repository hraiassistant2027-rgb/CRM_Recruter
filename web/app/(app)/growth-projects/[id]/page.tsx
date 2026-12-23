import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, GraduationCap, Paperclip, Pencil, Users } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { Alert, Card } from '@/components/ui';
import { eventDates, MATERIAL_COLUMNS, type LearningMaterial } from '@/lib/learning';
import { PROJECT_COLUMNS, type GrowthProject } from '@/lib/projects';
import { projectStats, studentsHref } from '@/components/project-card';
import { MaterialsCard } from '@/components/materials-card';
import { UniTag } from '@/components/uni-tag';
import { ProjectBudget } from '@/components/project-budget';
import { can } from '@/lib/permissions';
import { kyivToday } from '@/lib/vacancy-report';
import { DeleteProjectButton, ProjectForm } from '../client';
import { projectOptions } from '../options';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return { title: 'Проєкт' };
  const supabase = await createClient();
  const { data } = await supabase.from('growth_projects').select('title').eq('id', id).maybeSingle<{ title: string }>();
  return { title: data?.title ?? 'Проєкт' };
}

function Stat({ icon: Icon, label, value, href }: { icon: typeof Users; label: string; value: number; href?: string }) {
  const body = (
    <>
      <Icon className="h-5 w-5 text-accent-strong" aria-hidden />
      <span className="text-3xl font-bold tabular-nums text-ink">{value}</span>
      <span className="text-sm text-ink-soft">{label}</span>
    </>
  );
  const cls = 'flex flex-col gap-1 rounded-2xl bg-surface/70 p-4';
  return href ? (
    <Link href={href} className={`${cls} ring-1 ring-accent/30 transition hover:-translate-y-0.5 hover:bg-accent/10`} title="Відкрити цих студентів у «Студентах»">
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

// Картка проєкту участі
export default async function GrowthProjectPage({ params, searchParams }: Props) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const session = await requireSession();
  const isNew = (await searchParams).new === '1';
  const supabase = await createClient();
  const [{ data }, { data: matData }, opts] = await Promise.all([
    supabase.from('growth_projects').select(PROJECT_COLUMNS).eq('id', id).maybeSingle(),
    supabase.from('learning_materials').select(MATERIAL_COLUMNS).eq('project_id', id).order('created_at', { ascending: false }),
    projectOptions(supabase),
  ]);
  const p = data as GrowthProject | null;
  if (!p) notFound();
  const materials = (matData ?? []) as LearningMaterial[];
  const stats = (await projectStats(supabase, [p])).get(p.id)!;
  const uni = p.university_id ? opts.unis.find((u) => u.id === p.university_id) : null;
  const ids = [...new Set(materials.map((m) => m.created_by).filter(Boolean))] as string[];
  const { data: authors } = ids.length ? await supabase.from('profiles').select('id, full_name').in('id', ids) : { data: [] };
  const who = new Map(((authors ?? []) as { id: string; full_name: string }[]).map((x) => [x.id, x.full_name]));
  const people = [...stats.people, ...(p.participants_note ? [p.participants_note] : [])];

  return (
    <div className="page-in space-y-5">
      <Link href={uni ? `/universities/${uni.id}` : '/growth-projects'} className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft transition hover:text-ink">
        <ArrowLeft className="h-4 w-4" aria-hidden /> {uni ? uni.short_name || uni.name : 'Проєкти участі'}
      </Link>
      {isNew && <Alert kind="success">Проєкт створено. Тепер додайте матеріали: презентації, анкети, фото, сценарій.</Alert>}

      <Card className="space-y-4 md:p-6">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink-soft">{p.starts_on ? eventDates({ starts_on: p.starts_on, ends_on: p.ends_on, dates_text: null }) : 'Дату не вказано'}</p>
          <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink md:text-[28px]">{p.title}</h1>
          <div className="flex flex-wrap items-center gap-1.5">
            {uni && <UniTag uni={uni} full />}
            {p.event_id && opts.eventTitle.get(p.event_id) && (
              <Link href={`/learning/item/${p.event_id}`} className="rounded-full bg-panel px-2.5 py-0.5 text-xs font-semibold text-ink-soft hover:text-ink">
                Захід: {opts.eventTitle.get(p.event_id)}
              </Link>
            )}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat icon={Users} label={people.length ? people.join(', ') : 'учасників не вказано'} value={stats.people.length} />
          <Stat icon={Paperclip} label="матеріалів" value={materials.length} />
          <Stat
            icon={GraduationCap}
            label={p.student_event ? `студентів у базі з позначкою «${p.student_event}»` : 'позначку для «Студентів» не вказано'}
            value={stats.students}
            href={p.student_event ? studentsHref(p.student_event) : undefined}
          />
        </div>
        {p.summary && <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{p.summary}</p>}
      </Card>

      {can(session.permissions, 'budget.manage') && <ProjectBudget projectId={p.id} today={kyivToday()} />}

      <MaterialsCard materials={materials} who={who} userId={session.userId} projectId={p.id} hint="Усе, що розробили для заходу: презентації, анкети, роздатка, фото, сценарій" />

      <details className="rounded-3xl bg-white p-5 shadow-card">
        <summary className="inline-flex cursor-pointer select-none items-center gap-2 text-base font-semibold text-ink">
          <Pencil className="h-4 w-4" aria-hidden /> Редагувати проєкт
        </summary>
        <div className="mt-4 space-y-4">
          <ProjectForm project={p} universities={opts.universities} events={opts.events} people={opts.people} />
          <DeleteProjectButton id={p.id} />
        </div>
      </details>
    </div>
  );
}
