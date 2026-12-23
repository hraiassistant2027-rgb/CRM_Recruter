import Link from '@/components/link';
import { ArrowRight, Briefcase, CalendarCheck, ListTodo, Plus, Sparkles, TrendingUp, UserCheck, UserMinus, Users } from 'lucide-react';
import { loadDismissalStats } from '@/lib/dismissals';
import { createClient } from '@/lib/supabase/server';
import { KIND_LABELS } from '@/lib/interviews';
import { addDays, dateToKyiv, formatTime, todayKyiv } from '@/lib/time';
import { TASK_COLUMNS, type Task } from '@/lib/tasks';
import { DeskStickers } from '@/components/desk-stickers';
import { TaskItem } from '@/components/task-item';

type Desk = {
  kpi: {
    active_vacancies: number;
    active_vacancies_new: number;
    in_work: number;
    in_work_new: number;
    interviews_week: number;
    interviews_today: number;
    plan_total: number;
    plan_done: number;
  };
  funnel: { total: number; prev: number; last: number; steps: { name: string; count: number }[] };
  vacancies: { id: string; title: string; place: string | null; priority: string; days: number; in_selection: number }[];
  closing: { month: string; closed: number; hired: number }[];
  agenda: { id: string; starts_at: string; kind: string; candidate_id: string; candidate_name: string; vacancy_title: string; meet_link: string | null }[];
  sources: { name: string; count: number }[];
  waiting: number;
};

// Дата на n місяців раніше/пізніше (YYYY-MM-DD)
function addMonthsIso(d: string, n: number): string {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, day)).toISOString().slice(0, 10);
}

const MONTHS = ['Січ', 'Лют', 'Бер', 'Кві', 'Тра', 'Чер', 'Лип', 'Сер', 'Вер', 'Жов', 'Лис', 'Гру'];
const WEEKDAYS = ['НД', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'];
const PRIORITY: Record<string, { label: string; cls: string } | undefined> = {
  urgent: { label: 'Терміново', cls: 'bg-accent text-on-accent' },
  high: { label: 'Високий', cls: 'bg-accent-soft text-accent-strong' },
};
const CHART = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-6)'];

function Panel({ title, action, children, className = '' }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`glass flex min-w-0 flex-col rounded-3xl bg-white p-4 shadow-card md:p-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="text-lg font-bold tracking-tight">{title}</h2>
        {action}
      </div>
      <div className="flex-1">{children}</div>
    </section>
  );
}

function Delta({ children, tone = 'ok' }: { children: React.ReactNode; tone?: 'ok' | 'muted' }) {
  return <span className={`text-xs font-semibold ${tone === 'ok' ? 'text-ok' : 'text-ink-soft'}`}>{children}</span>;
}

function Tile({ icon: Icon, value, label, delta, href }: { icon: typeof Users; value: number; label: string; delta: React.ReactNode; href: string }) {
  return (
    <Link href={href} className="glass group flex min-w-0 flex-col rounded-3xl bg-white p-4 shadow-card transition hover:-translate-y-0.5 md:p-5">
      <span className="grid h-11 w-11 place-items-center rounded-2xl bg-accent-soft text-accent-strong">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="mt-3 text-3xl font-bold tabular-nums tracking-tight md:mt-4 md:text-4xl">{value}</span>
      <span className="mt-1 text-sm text-ink-soft">{label}</span>
      <span className="mt-2">{delta}</span>
    </Link>
  );
}

function PlanRing({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <div className="glass group flex items-center gap-4 rounded-3xl bg-white p-4 shadow-card max-sm:col-span-2 md:p-5">
      <svg viewBox="0 0 110 110" className="desk-dial h-20 w-20 shrink-0 md:h-28 md:w-28 -rotate-90 rounded-full" role="img" aria-label={`Виконання плану ${pct}%`}>
        <circle className="dial-track" cx="55" cy="55" r={r} fill="none" stroke="var(--color-panel)" strokeWidth="12" />
        <circle className="dial-arc" cx="55" cy="55" r={r} fill="none" stroke="var(--color-accent)" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${(c * Math.min(pct, 100)) / 100} ${c}`} />
      </svg>
      <div>
        <p className="text-4xl font-bold tabular-nums tracking-tight">{pct}%</p>
        <p className="text-sm text-ink-soft">Виконання плану</p>
        <p className="mt-1 text-xs text-ink-soft">
          закрито {done} з {total} позицій цього кварталу
        </p>
      </div>
    </div>
  );
}

function Funnel({ steps }: { steps: Desk['funnel']['steps'] }) {
  const max = Math.max(1, ...steps.map((s) => s.count));
  return (
    <ul className="desk-funnel space-y-3">
      {steps.map((s) => (
        <li key={s.name} className="funnel-row grid grid-cols-[6.5rem_1fr_2rem] items-center gap-2 text-sm md:grid-cols-[8.5rem_1fr_3rem] md:gap-3" title={`${s.name}: ${s.count}`}>
          <span className="text-ink-soft">{s.name}</span>
          <span className="funnel-track h-7 overflow-hidden rounded-full bg-panel">
            <span
              className="funnel-bar block h-full rounded-full"
              style={{
                width: `${Math.max(s.count ? 4 : 0, (s.count / max) * 100)}%`,
                background: 'linear-gradient(90deg, var(--color-accent), color-mix(in oklab, var(--color-accent) 55%, white))',
              }}
            />
          </span>
          <span className="text-right text-base font-bold tabular-nums">{s.count}</span>
        </li>
      ))}
    </ul>
  );
}

function ClosingChart({ data }: { data: Desk['closing'] }) {
  const W = 520;
  const H = 170;
  const pad = { l: 28, r: 16, t: 16, b: 28 };
  const max = Math.max(1, ...data.map((d) => d.closed));
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, data.length - 1);
  const y = (v: number) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.closed).toFixed(1)}`).join(' ');
  const area = `${line} L${x(data.length - 1)},${H - pad.b} L${x(0)},${H - pad.b} Z`;
  const total = data.reduce((s, d) => s + d.closed, 0);
  return (
    <div>
      <p className="-mt-3 mb-2 text-xs text-ink-soft">Закрито вакансій за 6 місяців: {total}</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Закриті вакансії по місяцях за 6 місяців">
        <defs>
          <linearGradient id="desk-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.35" />
            <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((f) => (
          <line key={f} x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} stroke="var(--color-line)" strokeDasharray="3 4" />
        ))}
        <text x={pad.l - 8} y={y(max) + 4} textAnchor="end" fontSize="10" fill="var(--color-ink-soft)">
          {max}
        </text>
        <path d={area} fill="url(#desk-area)" />
        <path d={line} fill="none" stroke="var(--chart-1)" strokeWidth="2.5" />
        {data.map((d, i) => {
          const m = Number(d.month.slice(5)) - 1;
          return (
            <g key={d.month}>
              <circle cx={x(i)} cy={y(d.closed)} r="5" fill="var(--color-white)" stroke="var(--chart-1)" strokeWidth="2.5">
                <title>{`${MONTHS[m]}: закрито вакансій — ${d.closed}`}</title>
              </circle>
              {d.closed > 0 && (
                <text x={x(i)} y={y(d.closed) - 10} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--color-ink)">
                  {d.closed}
                </text>
              )}
              <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--color-ink-soft)">
                {MONTHS[m]}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function SourcesDonut({ data }: { data: Desk['sources'] }) {
  const top = data.slice(0, 4);
  const rest = data.slice(4).reduce((s, d) => s + d.count, 0);
  const items = rest ? [...top, { name: 'Інші', count: rest }] : top;
  const total = items.reduce((s, d) => s + d.count, 0);
  if (!total) return <p className="text-sm text-ink-soft">Ще немає кандидатів за останні 90 днів.</p>;
  const r = 52;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg viewBox="0 0 140 140" className="desk-donut h-36 w-36 shrink-0 -rotate-90 rounded-full" role="img" aria-label="Джерела кандидатів">
        {items.map((d, i) => {
          const len = (d.count / total) * c;
          const gap = items.length > 1 ? 2 : 0;
          const el = (
            <circle key={d.name} cx="70" cy="70" r={r} fill="none" stroke={CHART[i]} strokeWidth="22" strokeDasharray={`${Math.max(0, len - gap)} ${c}`} strokeDashoffset={-acc}>
              <title>{`${d.name}: ${d.count} (${Math.round((d.count / total) * 100)}%)`}</title>
            </circle>
          );
          acc += len;
          return el;
        })}
      </svg>
      <ul className="donut-legend min-w-40 flex-1 space-y-2 text-sm">
        {items.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2">
            <span className="h-3 w-3 shrink-0 rounded-full border-2 bg-transparent" style={{ borderColor: CHART[i] }} />
            <span className="flex-1 truncate">{d.name}</span>
            <span className="font-semibold tabular-nums">{Math.round((d.count / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Agenda({ items }: { items: Desk['agenda'] }) {
  if (!items.length) return <p className="text-sm text-ink-soft">Найближчих співбесід немає.</p>;
  const today = todayKyiv();
  let lastDay = '';
  return (
    <ul className="space-y-2">
      {items.map((i) => {
        const day = dateToKyiv(i.starts_at).date;
        const showDay = day !== lastDay;
        lastDay = day;
        const d = new Date(`${day}T12:00:00Z`);
        return (
          <li key={i.id} className="flex items-stretch gap-3">
            <span className={`flex w-14 shrink-0 flex-col items-center justify-center rounded-2xl py-1.5 text-center ${showDay ? (day === today ? 'bg-accent text-on-accent' : 'bg-panel') : ''}`}>
              {showDay && (
                <>
                  <span className="text-[10px] font-semibold uppercase opacity-80">{WEEKDAYS[d.getUTCDay()]}</span>
                  <span className="text-lg font-bold leading-none">{d.getUTCDate()}</span>
                  <span className="text-[10px] opacity-80">{MONTHS[d.getUTCMonth()]}</span>
                </>
              )}
            </span>
            <Link href={`/candidates/${i.candidate_id}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 py-2 hover:bg-panel">
              <span className="text-sm font-semibold tabular-nums">{formatTime(i.starts_at)}</span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{i.candidate_name}</span>
                <span className="block truncate text-xs text-ink-soft">
                  {KIND_LABELS[i.kind] ?? i.kind} — {i.vacancy_title}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// Робочий стіл рекрутера: усе по моїх вакансіях, кандидатах і воронці
export async function RecruiterDesk({ extra }: { extra?: React.ReactNode }) {
  const supabase = await createClient();
  const today = todayKyiv();
  const hiresFrom = addMonthsIso(today, -6);
  const [{ data, error }, { data: taskRows }, myHires] = await Promise.all([
    supabase.rpc('recruiter_desk'),
    // Мої задачі (особисті, бачу лише я): відкриті, найближчі першими
    supabase.from('recruiter_tasks').select(TASK_COLUMNS).is('done_at', null).order('due_date', { ascending: true, nullsFirst: false }).order('due_at', { ascending: true, nullsFirst: true }).limit(200),
    // Мої найми за 6 місяців: скільки ще працюють і скільки звільнились (лише мій простір)
    loadDismissalStats(supabase, hiresFrom, today, null, true),
  ]);
  const d = data as Desk | null;
  const tasks = (taskRows ?? []) as Task[];
  // Стікери — задачі на сьогодні і прострочені; у панелі — наступні (до тижня) і без дати
  const stickers = tasks.filter((t) => t.due_date && t.due_date <= today);
  const weekEnd = addDays(today, 7);
  const upcoming = [...tasks.filter((t) => t.due_date && t.due_date > today && t.due_date <= weekEnd), ...tasks.filter((t) => !t.due_date)].slice(0, 8);
  const trend = d && d.funnel.prev ? Math.round(((d.funnel.last - d.funnel.prev) / d.funnel.prev) * 100) : null;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold leading-tight tracking-tight md:text-[28px]">Мій робочий стіл</h1>
          <p className="text-sm text-ink-soft">Ось як виглядає ваша ситуація з рекрутингом сьогодні</p>
        </div>
      </div>
      <DeskStickers tasks={stickers} today={today} />
      {!d ? (
        <p className="rounded-3xl bg-white p-6 text-sm text-danger shadow-card">Не вдалося завантажити робочий стіл{error ? `: ${error.message}` : ''}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
            <Tile
              icon={Briefcase}
              value={d.kpi.active_vacancies}
              label="Активних вакансій"
              href="/vacancies?mine=1"
              delta={<Delta tone={d.kpi.active_vacancies_new ? 'ok' : 'muted'}>{d.kpi.active_vacancies_new ? `↑ +${d.kpi.active_vacancies_new} за 30 днів` : 'нових за 30 днів немає'}</Delta>}
            />
            <Tile
              icon={Users}
              value={d.kpi.in_work}
              label="Кандидатів у роботі"
              href="/pipeline?mine=1"
              delta={<Delta tone={d.kpi.in_work_new ? 'ok' : 'muted'}>{d.kpi.in_work_new ? `↑ +${d.kpi.in_work_new} за тиждень` : 'нових за тиждень немає'}</Delta>}
            />
            <Tile
              icon={CalendarCheck}
              value={d.kpi.interviews_week}
              label="Співбесід цього тижня"
              href="/calendar"
              delta={<Delta tone={d.kpi.interviews_today ? 'ok' : 'muted'}>{d.kpi.interviews_today ? `сьогодні: ${d.kpi.interviews_today}` : 'сьогодні немає'}</Delta>}
            />
            <PlanRing done={d.kpi.plan_done} total={d.kpi.plan_total} />
          </div>
          <Panel
            title="Мої задачі"
            action={
              <span className="flex items-center gap-3">
                <Link href="/tasks" className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
                  <Plus className="h-4 w-4" aria-hidden /> Нова
                </Link>
                <Link href="/tasks" className="text-sm text-ink-soft hover:text-ink">
                  Усі задачі →
                </Link>
              </span>
            }
          >
            <p className="-mt-3 mb-2 flex items-center gap-1.5 text-xs text-ink-soft">
              <ListTodo className="h-3.5 w-3.5" aria-hidden /> Наступні 7 днів і задачі без дати · задачі на сьогодні — на стікерах угорі
            </p>
            {upcoming.length === 0 ? (
              <p className="text-sm text-ink-soft">Наступних задач немає.</p>
            ) : (
              <ul className="grid gap-x-8 divide-y divide-line md:grid-cols-2 md:divide-y-0">
                {upcoming.map((t) => (
                  <TaskItem key={t.id} task={t} />
                ))}
              </ul>
            )}
          </Panel>

          <div className="grid gap-5 xl:grid-cols-5">
            <Panel
              className="xl:col-span-3"
              title="Воронка рекрутингу"
              action={
                trend !== null && (
                  <span className={`inline-flex items-center gap-1 text-sm font-semibold ${trend >= 0 ? 'text-ok' : 'text-danger'}`} title="Нових кандидатів за 30 днів порівняно з попередніми 30">
                    <TrendingUp className="h-4 w-4" aria-hidden /> {trend >= 0 ? '+' : ''}
                    {trend}%
                  </span>
                )
              }
            >
              <p className="-mt-3 mb-4 text-xs text-ink-soft">Усього: {d.funnel.total} кандидатів за 90 днів на моїх вакансіях</p>
              <Funnel steps={d.funnel.steps} />
            </Panel>
            <Panel
              className="xl:col-span-2"
              title="Активні вакансії"
              action={
                <Link href="/vacancies?mine=1" className="text-sm text-ink-soft hover:text-ink">
                  Переглянути всі →
                </Link>
              }
            >
              {d.vacancies.length === 0 ? (
                <p className="text-sm text-ink-soft">На вас поки не призначено відкритих вакансій.</p>
              ) : (
                <ul className="max-h-[26rem] space-y-1 overflow-y-auto">
                  {d.vacancies.map((v) => {
                    const pr = PRIORITY[v.priority];
                    return (
                      <li key={v.id}>
                        <Link href={`/pipeline?vacancy=${v.id}`} title="Відкрити воронку вакансії" className="flex items-center gap-3 rounded-2xl px-2 py-2 hover:bg-panel">
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-soft text-sm font-bold text-accent-strong">{v.title.slice(0, 1)}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">{v.title}</span>
                            <span className="block truncate text-xs text-ink-soft">
                              {v.place ?? '—'} · {v.days} дн.
                            </span>
                          </span>
                          {pr && <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${pr.cls}`}>{pr.label}</span>}
                          <span className="w-8 text-right text-lg font-bold tabular-nums" title="Кандидатів у відборі">
                            {v.in_selection}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          </div>

          <div className="grid gap-5 xl:grid-cols-5">
            <Panel className="xl:col-span-3" title="Динаміка закриття вакансій">
              <ClosingChart data={d.closing} />
            </Panel>
            <Panel
              className="xl:col-span-2"
              title="Календар співбесід"
              action={
                <Link href="/calendar" className="text-sm text-ink-soft hover:text-ink">
                  Переглянути календар →
                </Link>
              }
            >
              <Agenda items={d.agenda} />
            </Panel>
          </div>

          {myHires && (
            <Panel
              title="Мої найми за 6 місяців"
              action={
                <Link href={`/candidates?review=dismissed&mine=1&hired_from=${hiresFrom}`} className="text-sm text-ink-soft hover:text-ink">
                  Звільнені →
                </Link>
              }
            >
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-2xl bg-panel p-3 md:p-4">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-soft"><UserCheck className="h-4 w-4" aria-hidden /> Найнято</p>
                  <p className="mt-1 text-3xl font-bold tabular-nums">{myHires.hires}</p>
                  <p className="text-xs text-ink-soft">вийшли на роботу</p>
                </div>
                <div className="rounded-2xl bg-panel p-3 md:p-4">
                  <p className="text-xs font-semibold text-ink-soft">Працюють</p>
                  <p className="mt-1 text-3xl font-bold tabular-nums text-ok">{myHires.hires - myHires.hires_left}</p>
                  <p className="text-xs text-ink-soft">
                    утримання {myHires.hires ? `${Math.round(((myHires.hires - myHires.hires_left) / myHires.hires) * 100)}%` : '—'}
                  </p>
                </div>
                <Link
                  href={`/candidates?review=dismissed&mine=1&hired_from=${hiresFrom}`}
                  className="rounded-2xl bg-panel p-3 transition hover:-translate-y-0.5 hover:shadow-card md:p-4"
                  title="Список моїх звільнених з причинами"
                >
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-soft"><UserMinus className="h-4 w-4" aria-hidden /> Звільнились</p>
                  <p className={`mt-1 text-3xl font-bold tabular-nums ${myHires.hires_left ? 'text-danger' : ''}`}>{myHires.hires_left}</p>
                  <p className="text-xs text-ink-soft">{myHires.hires_left ? `${myHires.hires_left_early} — у перші 3 міс.` : 'ніхто не звільнився'}</p>
                </Link>
              </div>
            </Panel>
          )}

          <div className="grid gap-5 xl:grid-cols-5">
            <Panel className="xl:col-span-3" title="Аналітика по джерелах">
              <p className="-mt-3 mb-4 text-xs text-ink-soft">Звідки прийшли мої кандидати за 90 днів</p>
              <SourcesDonut data={d.sources} />
            </Panel>
            <Link
              href={d.waiting ? '/pipeline?mine=1' : '/talent-pool'}
              className="group relative flex min-h-48 flex-col justify-between overflow-hidden rounded-3xl p-6 text-on-accent shadow-card xl:col-span-2"
              style={{ background: 'linear-gradient(135deg, var(--color-accent) 0%, color-mix(in oklab, var(--color-accent) 60%, black) 100%)' }}
            >
              <span aria-hidden className="absolute -right-10 -top-10 h-44 w-44 rounded-[2.5rem] bg-white/15 rotate-12" />
              <span aria-hidden className="absolute -bottom-12 right-16 h-32 w-32 rounded-[2rem] bg-black/10 -rotate-12" />
              <span className="relative inline-flex w-fit items-center gap-1.5 rounded-full bg-black/15 px-3 py-1 text-xs font-semibold">
                <Sparkles className="h-3.5 w-3.5" aria-hidden /> {d.waiting ? 'Потребує уваги' : 'Усе під контролем'}
              </span>
              <span className="relative">
                <span className="block text-2xl font-bold leading-tight">
                  {d.waiting ? `${d.waiting} кандидатів чекають на вашу реакцію` : 'Усі кандидати опрацьовані'}
                </span>
                <span className="mt-1 block text-sm opacity-85">{d.waiting ? 'без руху на етапі понад 3 дні' : 'Час заглянути в перспективних кандидатів'}</span>
              </span>
              <span className="relative grid h-11 w-11 place-items-center self-end rounded-full bg-black/20 transition group-hover:translate-x-1">
                <ArrowRight className="h-5 w-5" aria-hidden />
              </span>
            </Link>
          </div>
          {extra}
        </>
      )}
    </div>
  );
}
