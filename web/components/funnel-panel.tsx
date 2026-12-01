'use client';
import { useState, useTransition } from 'react';
import { loadOverview } from '@/app/(app)/dashboard-actions';
import { CATEGORICAL, ChartCard, FunnelChart, PieChart, SourcesChart } from '@/components/dashboard-charts';
import type { Overview } from '@/components/dashboard-types';

const FIELD =
  'rounded-xl border border-field-line bg-field px-3 py-1.5 text-sm focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15';
const fmt = (d: string) => d.split('-').reverse().join('.');

// Воронка, причини відмов і джерела з фільтрами (вакансія, період). Фільтри оновлюють лише цей блок — сторінка не перезавантажується.
export function FunnelPanel({
  ws,
  noSourceHref,
  initial,
  vacancies,
}: {
  ws: string;
  noSourceHref: string;
  initial: Pick<Overview, 'funnel' | 'reasons' | 'sources'>;
  vacancies: { id: string; title: string }[];
}) {
  const [vacancy, setVacancy] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [side, setSide] = useState<'company' | 'candidate'>('company');
  const [data, setData] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const title = vacancy ? vacancies.find((v) => v.id === vacancy)?.title : null;
  const period = from || to ? `${from ? `з ${fmt(from)}` : ''}${from && to ? ' ' : ''}${to ? `по ${fmt(to)}` : ''}` : 'за весь період';
  const scope = title ? `Вакансія «${title}» · ${period}` : period.charAt(0).toUpperCase() + period.slice(1);

  const reload = (v: string, f: string, t: string) =>
    start(async () => {
      const r = await loadOverview(ws, v || null, f || null, t || null);
      if (r.data) {
        setData(r.data);
        setError(null);
      } else setError(r.error ?? 'Не вдалося оновити дані');
    });

  const reasons = data.reasons.filter((r) => r.side === side);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <label htmlFor={`dash-vacancy-${ws}`} className="text-sm text-ink-soft">
          Вакансія
        </label>
        <select
          id={`dash-vacancy-${ws}`}
          value={vacancy}
          disabled={pending}
          onChange={(e) => {
            setVacancy(e.target.value);
            reload(e.target.value, from, to);
          }}
          className={`max-w-64 ${FIELD}`}
        >
          <option value="">усі вакансії</option>
          {vacancies.map((v) => (
            <option key={v.id} value={v.id}>
              {v.title}
            </option>
          ))}
        </select>
        <label htmlFor={`dash-from-${ws}`} className="ml-2 text-sm text-ink-soft">
          з
        </label>
        <input
          id={`dash-from-${ws}`}
          type="date"
          value={from}
          max={to || undefined}
          disabled={pending}
          onChange={(e) => {
            setFrom(e.target.value);
            reload(vacancy, e.target.value, to);
          }}
          className={FIELD}
        />
        <label htmlFor={`dash-to-${ws}`} className="text-sm text-ink-soft">
          по
        </label>
        <input
          id={`dash-to-${ws}`}
          type="date"
          value={to}
          min={from || undefined}
          disabled={pending}
          onChange={(e) => {
            setTo(e.target.value);
            reload(vacancy, from, e.target.value);
          }}
          className={FIELD}
        />
        {(from || to) && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setFrom('');
              setTo('');
              reload(vacancy, '', '');
            }}
            className="rounded-xl px-2 py-1.5 text-xs text-ink-soft underline hover:text-ink"
          >
            скинути період
          </button>
        )}
        {pending && <span className="text-xs text-ink-soft">оновлюємо…</span>}
        {error && <span className="text-xs text-danger">{error}</span>}
      </div>

      <div className={`space-y-5 transition-opacity ${pending ? 'opacity-50' : ''}`} aria-busy={pending}>
        <ChartCard icon="funnel" title="Воронка рекрутингу" subtitle={`${scope} · кандидати, додані у вакансії за період`}>
          <FunnelChart rows={data.funnel} />
          <p className="mt-4 flex flex-wrap gap-4 text-[11px] text-ink-soft">
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--chart-pass)' }} aria-hidden />пройшли етап або ще на ньому</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--chart-out)' }} aria-hidden />вибули на етапі</span>
            <span>Наведіть на рядок — розбивка відмов і час на етапі</span>
          </p>
        </ChartCard>
        <div className="grid gap-5 sm:grid-cols-2">
          <ChartCard icon="reasons" title={title ? 'Причини відмов по вакансії' : 'Причини відмов'} subtitle={scope}>
            <div className="mb-3 inline-flex h-[38px] items-center rounded-xl bg-panel p-1 text-xs font-medium" role="tablist" aria-label="Чиї відмови">
              {(
                [
                  ['company', 'Наші відмови'],
                  ['candidate', 'Відмови кандидата'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={side === k}
                  onClick={() => setSide(k)}
                  className={`rounded-lg px-3 py-1.5 ${side === k ? 'bg-white text-ink shadow-sm' : 'text-ink-soft hover:text-ink'}`}
                >
                  {label} ({data.reasons.filter((r) => r.side === k).reduce((s, r) => s + r.count, 0)})
                </button>
              ))}
            </div>
            <PieChart
              key={side}
              label={side === 'company' ? 'Наші відмови' : 'Відмови кандидата'}
              empty={side === 'company' ? 'Наших відмов за цей період немає.' : 'Відмов кандидатів за цей період немає.'}
              items={reasons.map((r, i) => ({ name: r.name, count: r.count, color: CATEGORICAL[i % CATEGORICAL.length] }))}
            />
          </ChartCard>
          <ChartCard icon="sources" title={title ? 'Джерела щодо вакансії' : 'Джерела кандидатів'} subtitle={scope}>
            <SourcesChart items={data.sources} empty="Кандидатів із вказаним джерелом за цей період немає." noSourceHref={noSourceHref} />
          </ChartCard>
        </div>
      </div>
    </div>
  );
}
