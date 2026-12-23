import type { Metadata } from 'next';
import Link from '@/components/link';
import { ArrowRight, CalendarDays, School, Users } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { translateError } from '@/lib/errors';
import { todayKyiv } from '@/lib/time';
import { Alert, Card, PageHeader } from '@/components/ui';
import { eventDates } from '@/lib/learning';
import { UniLogo } from '@/components/uni-tag';
import { UniversityForm, UniversityLinkForm, type UniversityRow } from './client';

export const metadata: Metadata = { title: 'Вузи на контакті' };

type EventRow = { id: string; title: string; starts_on: string | null; ends_on: string | null; dates_text: string | null; university_id: string };

export default async function UniversitiesPage() {
  await requireSession();
  const supabase = await createClient();
  const today = todayKyiv();
  const [{ data, error }, { data: contacts }, { data: events }] = await Promise.all([
    supabase.from('universities').select('id, name, short_name, city, website, description, photo_path, photo_updated_at, logo_path, logo_updated_at, created_by').order('name'),
    supabase.from('university_contacts').select('university_id'),
    supabase
      .from('learning_events')
      .select('id, title, starts_on, ends_on, dates_text, university_id')
      .not('university_id', 'is', null)
      .or(`starts_on.is.null,starts_on.gte.${today},ends_on.gte.${today}`)
      .order('starts_on', { ascending: true, nullsFirst: false }),
  ]);
  const unis = (data ?? []) as UniversityRow[];
  const contactCount = new Map<string, number>();
  for (const c of (contacts ?? []) as { university_id: string }[]) contactCount.set(c.university_id, (contactCount.get(c.university_id) ?? 0) + 1);
  const nextEvent = new Map<string, EventRow>();
  for (const e of (events ?? []) as EventRow[]) if (!nextEvent.has(e.university_id)) nextEvent.set(e.university_id, e);

  return (
    <div className="page-in space-y-5">
      <PageHeader
        title="Вузи на контакті"
        description="Навчальні заклади, з якими ми працюємо: фото, опис, контактні особи і графік корисних для нас заходів (дні кар’єри, зустрічі зі студентами)."
      />
      {error && <Alert>{translateError(error)}</Alert>}

      {unis.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-soft">Ще немає жодного вузу. Додайте перший нижче.</p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {unis.map((u) => {
            const next = nextEvent.get(u.id);
            return (
              <Link
                key={u.id}
                href={`/universities/${u.id}`}
                className="group flex flex-col overflow-hidden rounded-3xl bg-white shadow-card transition duration-200 hover:-translate-y-1 hover:shadow-lg"
              >
                <div className="relative h-40 bg-soft">
                  {u.photo_path ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/university-photo/${u.id}?v=${encodeURIComponent(u.photo_updated_at ?? '')}`} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <School className="absolute inset-0 m-auto h-16 w-16 text-accent-strong opacity-30" aria-hidden />
                  )}
                  {u.short_name && (
                    <span className="absolute left-3 top-3 rounded-lg bg-white/90 px-2.5 py-1 text-xs font-bold text-ink shadow-card">{u.short_name}</span>
                  )}
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <h2 className="flex items-start gap-2 text-lg font-bold leading-snug tracking-tight text-ink">
                    <UniLogo uni={u} size={28} className="rounded-lg" />
                    {u.name}
                  </h2>
                  {u.city && <p className="text-sm text-ink-soft">{u.city}</p>}
                  {u.description && <p className="mt-2 line-clamp-2 text-sm text-ink-soft">{u.description}</p>}
                  <div className="mt-3 space-y-1 text-sm">
                    <p className="inline-flex items-center gap-1.5 text-ink-soft">
                      <Users className="h-4 w-4" aria-hidden /> Контактів: {contactCount.get(u.id) ?? 0}
                    </p>
                    <p className="flex items-start gap-1.5 text-ink-soft">
                      <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      {next ? (
                        <span>
                          <span className="font-semibold text-ink">{eventDates(next)}</span> — {next.title}
                        </span>
                      ) : (
                        'Найближчих заходів немає'
                      )}
                    </p>
                  </div>
                  <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-semibold text-accent-strong">
                    Відкрити <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <details className="rounded-3xl bg-white p-5 shadow-card" open={unis.length === 0}>
        <summary className="cursor-pointer select-none text-base font-semibold text-ink">Додати вуз</summary>
        <div className="mt-4">
          <UniversityLinkForm />
        </div>
        <details className="mt-4">
          <summary className="cursor-pointer select-none text-sm font-semibold text-ink-soft">Або заповнити вручну</summary>
          <p className="mt-2 text-sm text-ink-soft">Фото і контактних осіб додасте на картці вузу після збереження.</p>
          <div className="mt-3">
            <UniversityForm />
          </div>
        </details>
      </details>
    </div>
  );
}
