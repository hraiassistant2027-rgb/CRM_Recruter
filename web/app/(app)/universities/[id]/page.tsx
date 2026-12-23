import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound } from 'next/navigation';
import { ExternalLink, Mail, Phone, School } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { todayKyiv } from '@/lib/time';
import { Alert, Badge, Card } from '@/components/ui';
import { UniLogo } from '@/components/uni-tag';
import { ProjectCard, projectStats } from '@/components/project-card';
import { PROJECT_COLUMNS, type GrowthProject } from '@/lib/projects';
import { FORMAT_LABELS, LEARNING_COLUMNS, eventDates, isPast, priceLabel, type LearningEvent } from '@/lib/learning';
import { AddEventForm, DeleteEventButton, EventCheck, EventLinkForm } from '../../learning/client';
import { ContactForm, DeleteContact, DeleteUniversity, EditUniversity, PhotoControls, type UniversityRow } from '../client';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
type Contact = { id: string; full_name: string; position: string | null; phone: string | null; email: string | null; note: string | null };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return { title: 'Вуз' };
  const supabase = await createClient();
  const { data } = await supabase.from('universities').select('short_name, name').eq('id', id).maybeSingle<{ short_name: string | null; name: string }>();
  return { title: data ? data.short_name || data.name : 'Вуз' };
}

export default async function UniversityPage({ params, searchParams }: Props) {
  const { id } = await params;
  const fromLink = (await searchParams).from === 'link';
  if (!uuidSchema.safeParse(id).success) notFound();
  const session = await requireSession();
  const supabase = await createClient();
  const [{ data: uniData }, { data: contactData }, { data: eventData }, { data: markData }] = await Promise.all([
    supabase.from('universities').select('id, name, short_name, city, website, description, photo_path, photo_updated_at, logo_path, logo_updated_at, created_by').eq('id', id).maybeSingle(),
    supabase.from('university_contacts').select('id, full_name, position, phone, email, note').eq('university_id', id).order('created_at'),
    supabase.from('learning_events').select(LEARNING_COLUMNS).eq('university_id', id).order('starts_on', { ascending: true, nullsFirst: false }),
    supabase.from('learning_marks').select('event_id, status').eq('user_id', session.userId),
  ]);
  const uni = uniData as UniversityRow | null;
  if (!uni) notFound();
  // Проєкти участі з цим вузом: дати, учасники, матеріали, студенти-контакти
  const { data: projData } = await supabase.from('growth_projects').select(PROJECT_COLUMNS).eq('university_id', id).order('starts_on', { ascending: false, nullsFirst: false });
  const projects = (projData ?? []) as GrowthProject[];
  const pStats = await projectStats(supabase, projects);
  const contacts = (contactData ?? []) as Contact[];
  const today = todayKyiv();
  const all = (eventData ?? []) as LearningEvent[];
  const upcoming = all.filter((e) => !isPast(e, today));
  const past = all.filter((e) => isPast(e, today)).reverse();
  const picked = new Set(((markData ?? []) as { event_id: string; status: string }[]).filter((m) => m.status === 'picked').map((m) => m.event_id));

  const row = (e: LearningEvent) => (
    <li key={e.id} className="flex gap-3 py-3">
      <EventCheck id={e.id} picked={picked.has(e.id)} title={e.title} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink">{e.title}</p>
        <p className="text-sm text-ink-soft">
          {eventDates(e)}
          {e.starts_on && e.dates_text ? ` (${e.dates_text})` : ''} · {FORMAT_LABELS[e.format]}
          {e.city && e.format !== 'online' ? `, ${e.city}` : ''} · {priceLabel(e)}
        </p>
        {e.summary && <p className="mt-1 text-xs text-ink-soft">{e.summary}</p>}
      </div>
      <div className="flex shrink-0 items-start gap-1">
        {e.url && (
          <a href={e.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-semibold text-accent-strong hover:underline">
            Відкрити <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        )}
        {e.origin === 'manual' && e.created_by === session.userId && <DeleteEventButton id={e.id} />}
      </div>
    </li>
  );

  return (
    <div className="page-in space-y-5">
      {fromLink && <Alert kind="success">Картку заповнено з посилання. Перевірте дані — за потреби натисніть «Редагувати».</Alert>}
      <div className="flex flex-col gap-5 rounded-3xl bg-white p-5 shadow-card sm:flex-row md:p-6">
        {/* Фото — акуратний портретний формат 7×8, а не на всю шапку */}
        <div className="relative aspect-[7/8] w-40 shrink-0 self-center overflow-hidden rounded-2xl bg-soft shadow-card sm:w-56 sm:self-start">
          {uni.photo_path ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/university-photo/${uni.id}?v=${encodeURIComponent(uni.photo_updated_at ?? '')}`} alt={uni.name} className="h-full w-full object-cover" />
          ) : (
            <School className="absolute inset-0 m-auto h-16 w-16 text-accent-strong opacity-30" aria-hidden />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {uni.short_name && <Badge tone="dark">{uni.short_name}</Badge>}
            {uni.city && <Badge>{uni.city}</Badge>}
          </div>
          <div className="flex items-center gap-3">
            <UniLogo uni={uni} size={52} className="rounded-2xl shadow-card" />
            <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink md:text-[28px]">{uni.name}</h1>
          </div>
          {uni.website && (
            <a href={uni.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-accent-strong hover:underline">
              {uni.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          )}
          {uni.description && <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{uni.description}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <PhotoControls id={uni.id} hasPhoto={!!uni.photo_path} />
            <PhotoControls id={uni.id} hasPhoto={!!uni.logo_path} logo />
            <EditUniversity uni={uni} />
            <DeleteUniversity id={uni.id} />
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="text-lg font-bold text-ink">Контактні особи</h2>
          {contacts.length === 0 ? (
            <p className="text-sm text-ink-soft">Ще немає контактів.</p>
          ) : (
            <ul className="divide-y divide-line">
              {contacts.map((c) => (
                <li key={c.id} className="flex gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">{c.full_name}</p>
                    {c.position && <p className="text-sm text-ink-soft">{c.position}</p>}
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      {c.phone && (
                        <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1 text-accent-strong hover:underline">
                          <Phone className="h-3.5 w-3.5" aria-hidden /> {c.phone}
                        </a>
                      )}
                      {c.email && (
                        <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 text-accent-strong hover:underline">
                          <Mail className="h-3.5 w-3.5" aria-hidden /> {c.email}
                        </a>
                      )}
                    </div>
                    {c.note && <p className="mt-1 text-xs text-ink-soft">{c.note}</p>}
                  </div>
                  <DeleteContact id={c.id} universityId={uni.id} />
                </li>
              ))}
            </ul>
          )}
          <details className="rounded-2xl bg-surface/60 p-4">
            <summary className="cursor-pointer select-none text-sm font-semibold text-ink">Додати контакт</summary>
            <div className="mt-3">
              <ContactForm universityId={uni.id} />
            </div>
          </details>
        </Card>

        <Card className="space-y-4">
          <div>
            <h2 className="text-lg font-bold text-ink">Графік заходів</h2>
            <p className="text-sm text-ink-soft">
              Дні кар’єри, презентації, зустрічі зі студентами. Галочка ставить захід у ваш календар. Усі заходи вузів — також у{' '}
              <Link href="/career-events" className="font-semibold text-accent-strong hover:underline">
                Кар’єрних заходах
              </Link>
              .
            </p>
          </div>
          {upcoming.length === 0 ? <p className="text-sm text-ink-soft">Найближчих заходів немає.</p> : <ul className="divide-y divide-line">{upcoming.map(row)}</ul>}
          {past.length > 0 && (
            <details>
              <summary className="cursor-pointer select-none text-sm font-semibold text-ink-soft">Минулі заходи ({past.length})</summary>
              <ul className="divide-y divide-line">{past.map(row)}</ul>
            </details>
          )}
          <details className="rounded-2xl bg-surface/60 p-4">
            <summary className="cursor-pointer select-none text-sm font-semibold text-ink">Додати захід у графік</summary>
            <div className="mt-3">
              <EventLinkForm kind="career" universityId={uni.id} />
              <details className="mt-3">
                <summary className="cursor-pointer select-none text-sm font-semibold text-ink-soft">Або заповнити вручну</summary>
                <div className="mt-3">
                  <AddEventForm kind="career" universityId={uni.id} />
                </div>
              </details>
            </div>
          </details>
        </Card>
      </div>

      <section className="space-y-3" aria-label="Проєкти участі з вузом">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold text-ink">Проєкти участі</h2>
          <Link
            href={`/growth-projects?new=1&university=${uni.id}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent shadow-sm transition hover:-translate-y-0.5"
          >
            + Новий проєкт з вузом
          </Link>
        </div>
        {projects.length === 0 ? (
          <Card>
            <p className="text-sm text-ink-soft">Ще немає проєктів із цим вузом. Створіть проєкт, щоб зберегти матеріали заходу, учасників і кількість студентів-контактів.</p>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {projects.map((p) => (
              <ProjectCard key={p.id} p={p} stats={pStats.get(p.id)} uni={null} eventTitle={p.event_id ? (all.find((e) => e.id === p.event_id)?.title ?? null) : null} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
