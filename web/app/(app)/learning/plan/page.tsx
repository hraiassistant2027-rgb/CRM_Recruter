import type { Metadata } from 'next';
import Link from '@/components/link';
import { ArrowLeft } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { todayKyiv } from '@/lib/time';
import { Badge, Card, PageHeader } from '@/components/ui';
import { UniTag, type UniBrief } from '@/components/uni-tag';
import { KIND_INFO, LEARNING_COLUMNS, PLAN_COLORS, coversDay, eventDates, inMonth, monthCells, planMonths, type LearningEvent } from '@/lib/learning';

export const metadata: Metadata = { title: 'План навчання на пів року' };

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v) ?? '';
};

const MONTH = new Intl.DateTimeFormat('uk-UA', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const WEEK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];

function Chip({ active, href, children }: { active: boolean; href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`rounded-xl px-2.5 py-1.5 text-[13px] font-semibold transition md:px-3.5 md:py-2 md:text-sm hover:-translate-y-0.5 ${active ? 'bg-white text-ink shadow-card' : 'text-ink-soft hover:text-ink'}`}
    >
      {children}
    </Link>
  );
}

// План на пів року: відмічені галочками заходи в календарній сітці
export default async function LearningPlanPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const who = one(sp, 'who') === 'me' ? 'me' : 'team';
  const kind = ['training', 'career'].includes(one(sp, 'kind')) ? one(sp, 'kind') : '';
  const href = (patch: { who?: string; kind?: string }) => {
    const v = { who, kind, ...patch };
    const q = new URLSearchParams();
    if (v.who === 'me') q.set('who', 'me');
    if (v.kind) q.set('kind', v.kind);
    const s = q.toString();
    return s ? `/learning/plan?${s}` : '/learning/plan';
  };

  const today = todayKyiv();
  const months = planMonths(today, 6);
  const supabase = await createClient();
  const { data: planData } = await supabase.rpc('learning_plan');
  const plan = (planData ?? []) as { event_id: string; user_id: string; full_name: string }[];
  const rows = who === 'me' ? plan.filter((p) => p.user_id === session.userId) : plan;
  const names = new Map<string, string[]>();
  for (const p of rows) names.set(p.event_id, [...(names.get(p.event_id) ?? []), p.full_name]);
  const ids = [...names.keys()];
  const { data: evData } = ids.length ? await supabase.from('learning_events').select(`${LEARNING_COLUMNS}, universities(id, short_name, name, logo_path, logo_updated_at)`).in('id', ids) : { data: [] };
  type Row = LearningEvent & { universities: UniBrief | null };
  const all = ((evData ?? []) as unknown as Row[]).filter((e) => !kind || e.kind === kind).sort((a, b) => (a.starts_on ?? '9999').localeCompare(b.starts_on ?? '9999') || a.title.localeCompare(b.title));
  const last = new Date(Date.UTC(Number(months[5].slice(0, 4)), Number(months[5].slice(5, 7)), 0)).toISOString().slice(0, 10);
  const dated = all.filter((e) => e.starts_on && (e.ends_on ?? e.starts_on) >= months[0] && e.starts_on <= last);
  const undated = all.filter((e) => !e.starts_on);
  const color = new Map(dated.map((e, i) => [e.id, PLAN_COLORS[i % PLAN_COLORS.length]]));
  const upcoming = dated.filter((e) => (e.ends_on ?? e.starts_on)! >= today);

  const EventLine = ({ e }: { e: Row }) => (
    <li className="flex items-start gap-2">
      <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color.get(e.id) ?? '#adb5bd' }} aria-hidden />
      <div className="min-w-0">
        <Link href={`/learning/item/${e.id}`} className="font-semibold text-ink hover:text-accent-strong hover:underline">
          {e.title}
        </Link>
        {e.universities && <UniTag uni={e.universities} className="my-0.5" />}
        <p className="text-xs text-ink-soft">
          {eventDates(e)} · {KIND_INFO[e.kind].task}
          {who === 'team' && names.get(e.id) ? ` · ${names.get(e.id)!.join(', ')}` : ''}
        </p>
      </div>
    </li>
  );

  return (
    <div className="page-in space-y-5">
      <Link href="/learning" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft transition hover:text-ink">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Навчання HR/Рекрутмент
      </Link>
      <PageHeader
        title="План на пів року"
        description="Усе, що відмічено галочками: навчання, кар’єрні заходи і дні кар’єри у вузах. Ці ж заходи видно смугою над «Календарем». Натисніть на назву, щоб відкрити картку, виправити дані чи додати матеріали."
      />

      <div className="flex flex-wrap items-center gap-3">
        <nav className="inline-flex rounded-2xl bg-panel p-1" aria-label="Чий план">
          <Chip active={who === 'team'} href={href({ who: 'team' })}>
            Уся команда
          </Chip>
          <Chip active={who === 'me'} href={href({ who: 'me' })}>
            Мій план
          </Chip>
        </nav>
        <nav className="inline-flex rounded-2xl bg-panel p-1" aria-label="Підрозділ">
          <Chip active={!kind} href={href({ kind: '' })}>
            Усе
          </Chip>
          <Chip active={kind === 'training'} href={href({ kind: 'training' })}>
            Навчання
          </Chip>
          <Chip active={kind === 'career'} href={href({ kind: 'career' })}>
            Кар’єрні заходи і вузи
          </Chip>
        </nav>
        <Badge tone="ok">У плані: {dated.length}</Badge>
        {upcoming[0] && (
          <span className="text-sm text-ink-soft">
            Найближчий: <span className="font-semibold text-ink">{upcoming[0].title}</span>, {eventDates(upcoming[0])}
          </span>
        )}
      </div>

      {all.length === 0 && (
        <Card>
          <p className="text-sm text-ink-soft">
            {who === 'me' ? 'Ви ще нічого не відмітили.' : 'Команда ще нічого не відмітила.'} Поставте галочки біля потрібних заходів у{' '}
            <Link href="/learning" className="font-semibold text-accent-strong hover:underline">
              Навчанні
            </Link>{' '}
            або{' '}
            <Link href="/career-events" className="font-semibold text-accent-strong hover:underline">
              Кар’єрних заходах
            </Link>{' '}
            — вони з’являться тут.
          </p>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {months.map((m) => {
          const monthEvents = dated.filter((e) => inMonth(e, m));
          return (
            <Card key={m} className="space-y-3 md:p-5">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base font-bold capitalize text-ink">{MONTH.format(new Date(`${m}T00:00:00Z`)).replace(' р.', '')}</h2>
                {monthEvents.length > 0 && <span className="text-xs font-semibold text-ink-soft">{monthEvents.length}</span>}
              </div>
              <div className="grid grid-cols-7 gap-1 text-center">
                {WEEK.map((d, i) => (
                  <span key={d} className={`text-[11px] font-semibold uppercase ${i > 4 ? 'text-ink-soft/60' : 'text-ink-soft'}`}>
                    {d}
                  </span>
                ))}
                {monthCells(m).map((day, i) => {
                  if (!day) return <span key={`x${i}`} />;
                  const evs = monthEvents.filter((e) => coversDay(e, day));
                  const isToday = day === today;
                  return (
                    <div
                      key={day}
                      title={evs.map((e) => e.title).join('\n') || undefined}
                      className={`relative flex aspect-square flex-col items-center justify-start rounded-lg pt-1 text-xs tabular-nums transition ${
                        evs.length ? 'font-bold text-white shadow-sm hover:scale-110' : day < today ? 'text-ink-soft/50' : 'text-ink'
                      } ${isToday ? 'ring-2 ring-accent-strong ring-offset-1' : ''}`}
                      style={
                        evs.length === 1
                          ? { background: color.get(evs[0].id) }
                          : evs.length > 1
                            ? { background: `linear-gradient(135deg, ${evs.map((e, k) => `${color.get(e.id)} ${(k * 100) / evs.length}% ${((k + 1) * 100) / evs.length}%`).join(', ')})` }
                            : undefined
                      }
                    >
                      {Number(day.slice(8))}
                    </div>
                  );
                })}
              </div>
              {monthEvents.length > 0 ? (
                <ul className="space-y-2 border-t border-line pt-3 text-sm">
                  {monthEvents.map((e) => (
                    <EventLine key={e.id} e={e} />
                  ))}
                </ul>
              ) : (
                <p className="border-t border-line pt-3 text-xs text-ink-soft">Нічого не заплановано</p>
              )}
            </Card>
          );
        })}
      </div>

      {undated.length > 0 && (
        <Card className="space-y-3 md:p-5">
          <h2 className="text-base font-bold text-ink">Без точної дати</h2>
          <p className="text-sm text-ink-soft">Відкрийте картку і поставте дату — захід з’явиться в сітці.</p>
          <ul className="grid gap-2 text-sm md:grid-cols-2">
            {undated.map((e) => (
              <EventLine key={e.id} e={e} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
