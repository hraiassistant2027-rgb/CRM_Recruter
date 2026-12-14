// Графіки результатів анкет і опитувальників онбордингу (серверні компоненти)
import { Card } from '@/components/ui';
import { formatDate } from '@/lib/candidates';
import { roundLabel, ROUNDS, type QuestionStat, type Round } from '@/lib/adaptation';

export const fmt = (n: number | null) => (n == null ? '—' : n.toFixed(1).replace('.', ','));

export function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-card">
      <p className="text-xs font-semibold text-ink-soft">{label}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums">{value}</p>
      {note && <p className="mt-1 text-[11px] text-ink-soft">{note}</p>}
    </div>
  );
}

const SCALE_NOTE = ['зовсім ні', 'скоріше ні', 'частково', 'скоріше так', 'повністю так'];

// Оцінка 1–5: стовпчики розподілу + середня і порівняння з іншими анкетами
export function ScaleChart({ st, compare, round }: { st: Extract<QuestionStat, { kind: 'scale' }>; compare?: { avg1: number | null; avg2: number | null; avg3: number | null }; round?: Round }) {
  const max = Math.max(1, ...st.counts);
  return (
    <Card className="flex flex-col">
      <h3 className="text-sm font-semibold">{st.text}</h3>
      <div className="mt-3 flex items-end gap-5">
        <div className="shrink-0">
          <p className="text-4xl font-bold tabular-nums tracking-tight">{fmt(st.avg)}</p>
          <p className="text-xs text-ink-soft">середня з 5 · {st.n} відп.</p>
        </div>
        <div className="flex h-28 flex-1 items-end gap-2" role="img" aria-label={`Розподіл оцінок: ${st.counts.map((c, i) => `${i + 1} — ${c}`).join(', ')}`}>
          {st.counts.map((c, i) => (
            <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`Оцінка ${i + 1} (${SCALE_NOTE[i]}): ${c}`}>
              <span className="text-[11px] font-semibold tabular-nums">{c || ''}</span>
              <span
                className="w-full rounded-t-lg"
                style={{ height: `${c ? Math.max(6, (c / max) * 100) : 2}%`, background: 'var(--chart-1)', opacity: 0.35 + i * 0.16 }}
              />
              <span className="text-[11px] text-ink-soft">{i + 1}</span>
            </div>
          ))}
        </div>
      </div>
      {compare && (
        <div className="mt-auto flex flex-wrap gap-2 pt-3 text-[11px]">
          {ROUNDS.map((r) => {
            const v = r === 1 ? compare.avg1 : r === 2 ? compare.avg2 : compare.avg3;
            return (
              <span key={r} className={`rounded-full px-2 py-0.5 ${r === round ? 'bg-accent-soft font-semibold text-accent-strong' : 'bg-panel text-ink-soft'}`}>
                {roundLabel(r)}: {fmt(v)}
              </span>
            );
          })}
        </div>
      )}
    </Card>
  );
}

// Варіанти / так-ні: кільцева діаграма з легендою
export function ChoiceChart({ st }: { st: Extract<QuestionStat, { kind: 'choice' | 'yesno' }> }) {
  const total = st.items.reduce((a, b) => a + b.count, 0) || 1;
  const r = 46;
  const c = 2 * Math.PI * r;
  let acc = 0;
  const color = (i: number) => (st.kind === 'yesno' ? (i === 0 ? 'var(--chart-1)' : 'var(--chart-2)') : `var(--chart-${(i % 8) + 1})`);
  return (
    <Card>
      <h3 className="text-sm font-semibold">{st.text}</h3>
      <div className="mt-3 flex flex-wrap items-center gap-5">
        <svg viewBox="0 0 120 120" className="h-32 w-32 shrink-0 -rotate-90" role="img" aria-label={st.items.map((it) => `${it.name}: ${it.count}`).join(', ')}>
          <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-panel)" strokeWidth="20" />
          {st.items.map((it, i) => {
            const len = (it.count / total) * c;
            const el = it.count ? (
              <circle key={it.name} cx="60" cy="60" r={r} fill="none" stroke={color(i)} strokeWidth="20" strokeDasharray={`${Math.max(0, len - (st.items.filter((x) => x.count).length > 1 ? 2 : 0))} ${c}`} strokeDashoffset={-acc}>
                <title>{`${it.name}: ${it.count}`}</title>
              </circle>
            ) : null;
            acc += len;
            return el;
          })}
        </svg>
        <ul className="min-w-36 flex-1 space-y-1.5 text-sm">
          {st.items.map((it, i) => (
            <li key={it.name} className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full border-2" style={{ borderColor: color(i) }} aria-hidden />
              <span className="flex-1">{it.name}</span>
              <b className="tabular-nums">{it.count}</b>
              <span className="w-10 text-right text-xs text-ink-soft tabular-nums">{Math.round((it.count / total) * 100)}%</span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}


// Відкриті відповіді (текст) — картка зі списком
export function TextAnswers({ st, limit = 40 }: { st: Extract<QuestionStat, { kind: 'text' }>; limit?: number }) {
  return (
    <Card>
      <h3 className="mb-3 text-sm font-semibold">
        {st.text} <span className="font-normal text-ink-soft">· {st.n} відп.</span>
      </h3>
      <ul className="space-y-2">
        {st.answers.slice(0, limit).map((a, i) => (
          <li key={i} className="rounded-xl bg-panel px-3 py-2 text-sm">
            <p className="whitespace-pre-wrap">{a.text}</p>
            {(a.who || a.at) && (
              <p className="mt-1 text-[11px] text-ink-soft">
                {a.who}
                {a.who && a.at ? ' · ' : ''}
                {a.at ? formatDate(a.at) : ''}
              </p>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
