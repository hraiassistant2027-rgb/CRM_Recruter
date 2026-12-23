import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, CalendarRange, ExternalLink, Pencil } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { Badge, Card } from '@/components/ui';
import { UNI_BRIEF_COLUMNS, UniTag, type UniBrief } from '@/components/uni-tag';
import {
  FORMAT_LABELS,
  ITEM_TYPE_LABELS,
  KIND_INFO,
  LEARNING_COLUMNS,
  MATERIAL_COLUMNS,
  REGION_LABELS,
  eventDates,
  isMaterial,
  priceLabel,
  type LearningEvent,
  type LearningMaterial,
} from '@/lib/learning';
import { AddEventForm, DeleteEventButton, EventCheck } from '../../client';
import { MaterialsCard } from '@/components/materials-card';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return { title: 'Курс' };
  const supabase = await createClient();
  const { data } = await supabase.from('learning_events').select('title').eq('id', id).maybeSingle<{ title: string }>();
  return { title: data?.title ?? 'Курс' };
}


function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{label}</dt>
      <dd className="mt-1 text-sm text-ink">{children}</dd>
    </div>
  );
}

// Картка заходу / курсу: усі дані, редагування, матеріали
export default async function LearningItemPage({ params }: Props) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const session = await requireSession();
  const supabase = await createClient();
  const [{ data: evData }, { data: matData }, { data: markData }, { data: planData }, { data: uniData }] = await Promise.all([
    supabase.from('learning_events').select(LEARNING_COLUMNS).eq('id', id).maybeSingle(),
    supabase.from('learning_materials').select(MATERIAL_COLUMNS).eq('event_id', id).order('created_at', { ascending: false }),
    supabase.from('learning_marks').select('status').eq('event_id', id).eq('user_id', session.userId).maybeSingle(),
    supabase.rpc('learning_plan'),
    supabase.from('universities').select(UNI_BRIEF_COLUMNS).order('name'),
  ]);
  const e = evData as LearningEvent | null;
  if (!e) notFound();
  const info = KIND_INFO[e.kind];
  const materials = (matData ?? []) as LearningMaterial[];
  const picked = (markData as { status: string } | null)?.status === 'picked';
  const going = ((planData ?? []) as { event_id: string; full_name: string }[]).filter((p) => p.event_id === id).map((p) => p.full_name);
  const unis = (uniData ?? []) as UniBrief[];
  const uni = unis.find((u) => u.id === e.university_id);
  const ids = [...new Set(materials.map((m) => m.created_by).filter(Boolean))] as string[];
  const { data: people } = ids.length ? await supabase.from('profiles').select('id, full_name').in('id', ids) : { data: [] };
  const who = new Map(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));

  return (
    <div className="page-in space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={info.path} className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft transition hover:text-ink">
          <ArrowLeft className="h-4 w-4" aria-hidden /> {info.title}
        </Link>
        <Link href="/learning/plan" className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-strong transition hover:-translate-y-0.5">
          <CalendarRange className="h-4 w-4" aria-hidden /> План на пів року
        </Link>
      </div>

      <Card className="space-y-4 md:p-6">
        <div className="flex items-start gap-3">
          <EventCheck id={e.id} picked={picked} title={e.title} />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold text-ink md:text-2xl">{e.title}</h1>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {e.kind === 'training' && <Badge tone={isMaterial(e.item_type) ? 'warn' : 'neutral'}>{ITEM_TYPE_LABELS[e.item_type]}</Badge>}
              <Badge>{REGION_LABELS[e.region]}</Badge>
              {e.topic && <Badge>{e.topic}</Badge>}
              {uni && <UniTag uni={uni} full />}
              {e.origin === 'auto' ? <Badge tone="neutral">знайдено автопошуком</Badge> : <Badge tone="neutral">додано вручну</Badge>}
            </div>
          </div>
          {e.origin === 'manual' && e.created_by === session.userId && <DeleteEventButton id={e.id} />}
        </div>
        <p className="text-sm text-ink-soft">
          {picked ? 'Ви відмітили цей захід — він у вашому календарі.' : 'Поставте галочку, щоб додати в календар і план.'}
        </p>

        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Info label={info.provider}>{e.provider ?? '—'}</Info>
          <Info label="Дата">
            {eventDates(e)}
            {e.starts_on && e.dates_text && <span className="block text-xs text-ink-soft">{e.dates_text}</span>}
          </Info>
          <Info label="Форма">
            {FORMAT_LABELS[e.format]}
            {e.city && e.format !== 'online' ? `, ${e.city}` : ''}
          </Info>
          <Info label="Вартість">{priceLabel(e)}</Info>
        </dl>
        {e.summary && <Info label="Короткий зміст">{e.summary}</Info>}
        {e.value && <Info label="Практична цінність для нас">{e.value}</Info>}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          {e.url && (
            <a
              href={e.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-accent-strong hover:underline"
            >
              Сторінка заходу <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          )}
          {going.length > 0 && <span className="text-ink-soft">Ідуть: {going.join(', ')}</span>}
          <Link
            href={`/growth-projects?new=1&event=${e.id}${e.university_id ? `&university=${e.university_id}` : ''}`}
            className="inline-flex items-center gap-1 font-semibold text-accent-strong hover:underline"
          >
            + Проєкт участі з матеріалами
          </Link>
        </div>
      </Card>

      <MaterialsCard materials={materials} who={who} userId={session.userId} eventId={e.id} />

      <details className="rounded-3xl bg-white p-5 shadow-card">
        <summary className="inline-flex cursor-pointer select-none items-center gap-2 text-base font-semibold text-ink">
          <Pencil className="h-4 w-4" aria-hidden /> Редагувати дані
        </summary>
        <p className="mt-1 text-sm text-ink-soft">
          Виправте назву, дати, вартість чи опис. Якщо змінити дату, вона оновиться і в календарях тих, хто відмітив захід.
        </p>
        <div className="mt-4">
          <AddEventForm kind={e.kind} event={e} universities={e.kind === 'career' ? unis : []} />
        </div>
      </details>
    </div>
  );
}
