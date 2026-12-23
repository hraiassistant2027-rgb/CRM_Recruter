'use client';
import Link from '@/components/link';
import { useState, useTransition, type ReactNode } from 'react';
import { loadHrKpis } from '@/app/(app)/dashboard-actions';
import type { HrKpis } from '@/components/hr-kpis-types';
import { Avatar } from '@/components/avatar';
import { AlertTriangle, BarChart3, CalendarRange, CheckCircle2, Clock, Handshake, Hourglass, UserMinus, UserX, type LucideIcon } from 'lucide-react';
import { DISMISSAL_LABELS } from '@/lib/dismissals';

const FIELD =
  'rounded-xl border border-field-line bg-field px-3 py-1.5 text-sm focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15';
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');
const days = (n: number | null) => (n == null ? '—' : `${n.toString().replace('.', ',')} дн.`);

// Тематична іконка показника — у круглій плашці праворуч
export function TileIcon({ icon: Icon, ring }: { icon?: LucideIcon; ring?: number | null }) {
  if (ring != null) {
    const C = 2 * Math.PI * 15;
    return (
      <svg viewBox="0 0 40 40" className="h-11 w-11 shrink-0 -rotate-90" aria-hidden>
        <circle cx="20" cy="20" r="15" fill="none" stroke="var(--color-accent-soft)" strokeWidth="6" />
        <circle cx="20" cy="20" r="15" fill="none" stroke="var(--chart-2)" strokeWidth="6" strokeDasharray={`${(C * Math.min(100, Math.max(0, ring))) / 100} ${C}`} />
      </svg>
    );
  }
  if (!Icon) return null;
  return (
    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong" aria-hidden>
      <Icon className="h-5 w-5" />
    </span>
  );
}

function Tile({ label, value, note, tone = 'plain', hint, icon, ring }: { label: string; value: ReactNode; note?: ReactNode; tone?: 'plain' | 'soft' | 'warn'; hint: string; icon?: LucideIcon; ring?: number | null }) {
  return (
    <div
      className={`relative flex h-[8.75rem] flex-col overflow-hidden rounded-2xl p-4 ${tone === 'soft' ? 'bg-soft' : tone === 'warn' ? 'bg-warn-soft' : 'bg-white'}`}
      title={hint}
    >
      <span className="absolute right-3 top-3">
        <TileIcon icon={icon} ring={ring} />
      </span>
      <p className="pr-12 text-xs font-semibold text-ink-soft">{label}</p>
      <p className="mt-1.5 text-3xl font-bold leading-none tracking-tight tabular-nums">{value}</p>
      {note && <p className="mt-auto line-clamp-3 pt-2 text-[11px] leading-snug text-ink-soft">{note}</p>}
    </div>
  );
}

type Preset = 'month' | 'prev' | 'quarter' | 'all' | 'custom';
function presetRange(p: Exclude<Preset, 'custom'>, today: string): [string, string] {
  const [y, m] = today.split('-').map(Number);
  const iso = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
  if (p === 'month') return [iso(y, m, 1), today];
  if (p === 'prev') return [iso(y, m - 1, 1), iso(y, m, 0)];
  if (p === 'all') return ['2020-01-01', today];
  return [iso(y, m - 2, 1), today];
}

// Ключові показники для HRD: результат, швидкість, якість процесу, ризики і рекрутери — за обраний період
export function HrKpisPanel({ ws, initial, today, compact }: { ws: string; initial: HrKpis; today: string; compact: boolean }) {
  const [preset, setPreset] = useState<Preset>('month');
  const [[from, to], setRange] = useState(presetRange('month', today));
  const [d, setData] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // Категорія: усі / робочі спеціальності / офісні
  const [category, setCategory] = useState('');

  const reload = (f: string, t: string, cat = category) =>
    start(async () => {
      const r = await loadHrKpis(ws, f, t, cat);
      if (r.data) {
        setData(r.data);
        setError(null);
      } else setError(r.error ?? 'Не вдалося оновити');
    });

  // Одна вакансія — один рядок: на скільки днів прострочена і скільки днів без кандидатів
  // + критична проблема, яку рекрутер записав у картці вакансії (такі вакансії — першими)
  type Risk = { id: string; title: string; over: number | null; idle: number | null; issue: string | null };
  const riskMap = new Map<string, Risk>();
  const riskOf = (id: string, title: string) => riskMap.get(id) ?? { id, title, over: null, idle: null, issue: null };
  for (const v of d.overdue) riskMap.set(v.id, { ...riskOf(v.id, v.title), over: v.days - v.plan });
  for (const v of d.no_candidates) riskMap.set(v.id, { ...riskOf(v.id, v.title), idle: v.days });
  const critical = d.critical ?? [];
  for (const v of critical) riskMap.set(v.id, { ...riskOf(v.id, v.title), issue: v.issue });
  const risks = [...riskMap.values()].sort(
    (x, y) => Number(!!y.issue) - Number(!!x.issue) || Math.max(y.over ?? 0, y.idle ?? 0) - Math.max(x.over ?? 0, x.idle ?? 0),
  );
  const closedOffers = d.offers.accepted + d.offers.declined;
  // Звільнення за період (якщо база ще без міграції — нулі)
  const dis = d.dismissals ?? { dismissed: 0, early: 0, reasons: [], hires: 0, hires_left: 0, hires_left_early: 0, cohort: 0, cohort_stayed: 0 };
  const maxReason = Math.max(1, ...dis.reasons.map((r) => r.count));
  const dismissedHref = (reason?: string) => {
    const qs = new URLSearchParams({ review: 'dismissed', from, to });
    if (category) qs.set('category', category);
    if (reason) qs.set('reason', reason);
    return `/candidates?${qs}`;
  };

  return (
    <section className="flex flex-col rounded-[28px] bg-panel p-4 shadow-card">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto flex items-center gap-2 text-lg font-bold tracking-tight">
          <BarChart3 className="h-5 w-5 text-accent-strong" aria-hidden /> Ключові показники HR
        </h2>
        <div className="flex rounded-xl border border-field-line bg-field p-0.5 text-sm" role="group" aria-label="Категорія вакансій">
          {[['', 'Усі'], ['worker', 'Робочі'], ['office', 'Офісні'], ['itr', 'ІТР']].map(([key, label]) => (
            <button
              key={key || 'all'}
              type="button"
              disabled={pending}
              aria-pressed={category === key}
              onClick={() => {
                setCategory(key);
                reload(from, to, key);
              }}
              className={`rounded-lg px-3 py-1 ${category === key ? 'bg-accent font-semibold text-on-accent' : 'text-ink-soft hover:text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          value={preset}
          disabled={pending}
          aria-label="Період показників"
          onChange={(e) => {
            const p = e.target.value as Preset;
            setPreset(p);
            if (p !== 'custom') {
              const r = presetRange(p, today);
              setRange(r);
              reload(r[0], r[1]);
            }
          }}
          className={FIELD}
        >
          <option value="month">цей місяць</option>
          <option value="prev">минулий місяць</option>
          <option value="quarter">останні 3 місяці</option>
          <option value="all">весь період</option>
          <option value="custom">свій період…</option>
        </select>
        {preset === 'custom' && (
          <>
            <input type="date" value={from} max={to} aria-label="З" className={FIELD} onChange={(e) => { setRange([e.target.value, to]); if (e.target.value) reload(e.target.value, to); }} />
            <input type="date" value={to} min={from} aria-label="По" className={FIELD} onChange={(e) => { setRange([from, e.target.value]); if (e.target.value) reload(from, e.target.value); }} />
          </>
        )}
        {error && <span className="text-xs text-danger">{error}</span>}
      </div>

      <div className="space-y-3">
        {/* Результат і швидкість */}
        <div className={`grid gap-2 ${compact ? 'grid-cols-2 xl:grid-cols-4' : 'grid-cols-2 md:grid-cols-4'}`}>
          <Tile
            tone="soft"
            label="Закрито вакансій"
            value={d.closed_vacancies}
            note="за обраний період"
            icon={CheckCircle2}
            hint="Вакансії, закриті за період (кандидат вийшов на роботу)"
          />
          <Tile
            label="Покриття потреби"
            value={pct(d.headcount.hired, d.headcount.needed)}
            note={`${d.headcount.hired} з ${d.headcount.needed} місць у відкритих вакансіях`}
            ring={d.headcount.needed > 0 ? (d.headcount.hired / d.headcount.needed) * 100 : 0}
            hint="Скільки людей уже найнято у відкриті зараз вакансії від загальної кількості потрібних місць"
          />
          <Tile label="Time to hire" icon={Clock} value={days(d.time_to_hire)} note="від відгуку до виходу на роботу, в середньому" hint="Середня кількість днів від додавання кандидата у вакансію до найму (найми за період)" />
          <Tile label="Time to fill" icon={CalendarRange} value={days(d.time_to_fill)} note="від відкриття вакансії до виходу кандидата на роботу" hint="Середня кількість днів від відкриття вакансії до виходу кандидата (колонка «Працевлаштований») за період" />
          <Tile
            label="Прийняття оферу"
            icon={Handshake}
            value={pct(d.offers.accepted, closedOffers)}
            note={`Оферів: ${d.offers.made} · прийняли ${d.offers.accepted} · відмовились ${d.offers.declined} · вирішують ${d.offers.pending}`}
            tone={closedOffers > 0 && d.offers.accepted / closedOffers < 0.7 ? 'warn' : 'plain'}
            hint="Частка прийнятих оферів серед тих, по яких уже є рішення. Нижче 70% — сигнал переглянути умови"
          />
          <Tile
            label="Неявки на співбесіди"
            icon={UserX}
            value={pct(d.interviews.no_show, d.interviews.total)}
            note={`Співбесід: ${d.interviews.total} · проведено ${d.interviews.done} · не прийшли ${d.interviews.no_show}`}
            tone={d.interviews.total > 0 && d.interviews.no_show / d.interviews.total > 0.2 ? 'warn' : 'plain'}
            hint="Частка співбесід за період, на які кандидат не прийшов. Більше 20% — варто нагадувати кандидатам"
          />
          <Link href={dismissedHref()} className="block rounded-2xl transition hover:-translate-y-0.5 hover:shadow-card" title="Відкрити список звільнених за період">
            <Tile
              label="Звільнено"
              icon={UserMinus}
              value={<span className={dis.dismissed ? 'text-danger' : ''}>{dis.dismissed}</span>}
              note={dis.dismissed ? `з них ${dis.early} — до 3 міс. роботи` : 'за обраний період ніхто не звільнився'}
              tone={dis.dismissed > 0 && dis.early / dis.dismissed >= 0.5 ? 'warn' : 'plain'}
              hint="Скільки працевлаштованих звільнилися за період (позначка «Звільнено» в картці кандидата). До 3 міс. — пішли в перші 90 днів після виходу на роботу"
            />
          </Link>
          <Tile
            label="Утримання 3 міс."
            value={pct(dis.cohort_stayed, dis.cohort)}
            ring={dis.cohort > 0 ? (dis.cohort_stayed / dis.cohort) * 100 : 0}
            note={dis.cohort ? `${dis.cohort_stayed} з ${dis.cohort} найнятих за рік пропрацювали 3 міс.` : 'ще немає наймів старших за 3 міс.'}
            tone={dis.cohort > 0 && dis.cohort_stayed / dis.cohort < 0.8 ? 'warn' : 'plain'}
            hint="Найняті за 12 місяців до кінця періоду, які вже могли пропрацювати 3 місяці: яка частка з них не звільнилась у перші 90 днів"
          />
        </div>
        <p className="truncate px-1 text-[11px] text-ink-soft">
          Потік за період: нових кандидатів у базі — <b className="text-ink">{d.new_candidates}</b>, додано у вакансії — <b className="text-ink">{d.new_applications}</b>.
        </p>

        {/* Ризики: вакансії, що прострочені або стоять без кандидатів (кандидати, що «зависли», — на робочому столі рекрутера) */}
        <div className={`grid gap-3 ${compact ? '' : 'lg:grid-cols-2'}`}>
        <RiskList
          icon={Hourglass}
          title="Вакансії під ризиком"
          empty="Усі вакансії в межах плану і з кандидатами в роботі."
          count={risks.length}
          counters={[
            { label: 'критична проблема', value: critical.length, tone: 'danger' },
            { label: 'прострочені', value: d.overdue.length, tone: 'danger' },
            { label: 'без кандидатів', value: d.no_candidates.length, tone: 'warn' },
          ]}
          hint="Прострочена — відкрита довше за планову тривалість закриття. Без кандидатів — скільки днів у вакансії немає жодного кандидата в роботі (від останнього руху по кандидатах або від відкриття). Критична проблема — те, що рекрутер записав у картці вакансії"
        >
          {risks.slice(0, 30).map((v) => (
            <li key={v.id}>
              <div className="flex items-center justify-between gap-2">
                <Link href={`/vacancies/${v.id}`} className="truncate hover:underline">{v.title}</Link>
                <span className="flex shrink-0 gap-1.5 tabular-nums">
                  {v.over != null && <span className="rounded-full bg-danger-soft px-2 py-0.5 font-semibold text-danger">прострочена на {v.over} дн.</span>}
                  {v.idle != null && <span className="rounded-full bg-warn-soft px-2 py-0.5 font-semibold text-warn">без кандидатів {v.idle} дн.</span>}
                </span>
              </div>
              {v.issue && (
                <p className="mt-0.5 flex items-start gap-1 rounded-lg bg-danger-soft px-2 py-1 text-danger" title={v.issue}>
                  <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="line-clamp-2"><b>Критична проблема:</b> {v.issue}</span>
                </p>
              )}
            </li>
          ))}
        </RiskList>

        {/* Причини звільнень за період: натиснувши причину — список звільнених з нею */}
        <RiskList
          icon={UserMinus}
          title="Причини звільнень"
          empty="За обраний період звільнень немає."
          count={dis.dismissed}
          hint="Причини з позначки «Звільнено» в картці кандидата (в одного звільнення може бути кілька причин). Натисніть причину — відкриється список звільнених"
        >
          {dis.reasons.map((r) => (
            <li key={r.code}>
              <Link href={dismissedHref(r.code)} className="grid grid-cols-[9.5rem_1fr_1.75rem] items-center gap-2 rounded-lg px-1 py-0.5 hover:bg-surface" title={`${DISMISSAL_LABELS[r.code] ?? r.code}: ${r.count}`}>
                <span className="truncate">{DISMISSAL_LABELS[r.code] ?? r.code}</span>
                <span className="h-2 rounded-full bg-accent-soft">
                  <span className={`block h-2 rounded-full ${r.code === 'other' ? 'bg-ink-soft/50' : 'bg-accent'}`} style={{ width: `${(r.count / maxReason) * 100}%` }} />
                </span>
                <b className="text-right tabular-nums">{r.count}</b>
              </Link>
            </li>
          ))}
        </RiskList>
        </div>

        {/* Рекрутери */}
        {(
          <div className="h-[12.5rem] overflow-auto rounded-2xl bg-white">
            <table className="w-full min-w-[34rem] text-sm">
              <thead className="sticky top-0 bg-white text-left text-[11px] uppercase tracking-wide text-ink-soft">
                <tr className="border-b border-line">
                  <th className="px-3 py-2 font-medium">Рекрутер</th>
                  <th className="px-3 py-2 text-center font-medium">Вакансій</th>
                  <th className="px-3 py-2 text-center font-medium">Кандидатів у роботі</th>
                  <th className="px-3 py-2 text-center font-medium">Закрито вакансій</th>
                  <th className="px-3 py-2 text-center font-medium">Time to hire</th>
                  <th className="px-3 py-2 text-center font-medium">Зависли</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {d.recruiters.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-xs text-ink-soft">Немає вакансій з відповідальним рекрутером.</td>
                  </tr>
                )}
                {d.recruiters.map((r) => (
                  <tr key={r.id ?? r.name}>
                    <td className="px-3 py-2 font-medium">
                      <span className="flex items-center gap-2">
                        {r.id && <Avatar id={r.id} name={r.name} version={r.avatar} size={26} />}
                        {r.name}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">{r.vacancies}</td>
                    <td className="px-3 py-2 text-center tabular-nums">{r.active}</td>
                    <td className="px-3 py-2 text-center font-semibold tabular-nums">{r.closed ?? 0}</td>
                    <td className="px-3 py-2 text-center tabular-nums">{days(r.time_to_hire)}</td>
                    <td className={`px-3 py-2 text-center tabular-nums ${r.stuck ? 'font-semibold text-danger' : ''}`}>{r.stuck}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function RiskList({
  title,
  count,
  empty,
  hint,
  children,
  icon: Icon,
  counters,
}: {
  title: string;
  count: number;
  empty: string;
  hint: string;
  children: ReactNode;
  icon: LucideIcon;
  counters?: { label: string; value: number; tone: 'danger' | 'warn' }[];
}) {
  return (
    <div className="flex h-[12rem] flex-col rounded-2xl bg-white p-4" title={hint}>
      <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
        <span className={`grid h-7 w-7 place-items-center rounded-full ${count ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent-strong'}`} aria-hidden>
          <Icon className="h-4 w-4" />
        </span>
        {title}
        {counters ? (
          counters.map((c) => (
            <span
              key={c.label}
              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${!c.value ? 'bg-ok-soft text-ok' : c.tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn'}`}
            >
              {c.label}: {c.value}
            </span>
          ))
        ) : (
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${count ? 'bg-danger-soft text-danger' : 'bg-ok-soft text-ok'}`}>{count}</span>
        )}
      </p>
      {count === 0 ? <p className="text-xs text-ink-soft">{empty}</p> : <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto text-xs">{children}</ul>}
    </div>
  );
}
