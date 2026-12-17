'use client';
import { useActionState, useState } from 'react';
import { Alert } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { money } from '@/lib/ad-costs';
import { MONTHS_SHORT } from '@/lib/budget';
import type { FormState } from '@/lib/form-state';
import { savePlan } from '../actions';

type Row = { id: string; name: string; color: string; months: (number | null)[]; fact: number };

const num = (s: string) => {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

// Сітка плану: стаття × місяць. «На рік» — розкласти суму рівно на 12 місяців.
export function PlanGrid({ year, rows }: { year: number; rows: Row[] }) {
  const [state, action] = useActionState<FormState, FormData>(savePlan, {});
  const [values, setValues] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, r.months.map((m) => (m == null ? '' : String(m)))])),
  );
  const set = (id: string, i: number, v: string) => setValues((s) => ({ ...s, [id]: s[id].map((x, j) => (j === i ? v.replace(/[^\d.,\s]/g, '') : x)) }));
  const spread = (id: string, total: string) => {
    const t = num(total);
    if (!t) return;
    const per = Math.round((t / 12) * 100) / 100;
    const lastOne = Math.round((t - per * 11) * 100) / 100;
    setValues((s) => ({ ...s, [id]: Array.from({ length: 12 }, (_, i) => String(i === 11 ? lastOne : per)) }));
  };
  const rowSum = (id: string) => values[id].reduce((a, v) => a + num(v), 0);
  const colSum = (i: number) => rows.reduce((a, r) => a + num(values[r.id][i]), 0);
  const all = rows.reduce((a, r) => a + rowSum(r.id), 0);
  const cell = 'w-full min-w-[4.5rem] rounded-lg border border-field-line bg-field px-1.5 py-1 text-right text-xs tabular-nums focus:border-accent-strong';

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="year" value={year} />
      <div className="overflow-x-auto rounded-2xl bg-white shadow-card">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-panel text-left text-xs text-ink-soft">
            <tr>
              <th className="sticky left-0 bg-panel px-3 py-2.5 font-medium">Стаття</th>
              {MONTHS_SHORT.map((m) => (
                <th key={m} className="px-1 py-2.5 text-center font-medium">{m}</th>
              ))}
              <th className="px-3 py-2.5 text-right font-medium">Разом</th>
              <th className="px-3 py-2.5 font-medium">Розкласти на рік</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="sticky left-0 bg-white px-3 py-2">
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color }} aria-hidden /> {r.name}
                  </span>
                  <span className="block text-[11px] text-ink-soft">оплачено за рік: {money(r.fact)}</span>
                </td>
                {values[r.id].map((v, i) => (
                  <td key={i} className="px-0.5 py-2">
                    <input name={`p_${r.id}_${i + 1}`} value={v} onChange={(e) => set(r.id, i, e.target.value)} inputMode="decimal" aria-label={`${r.name}, ${MONTHS_SHORT[i]}`} className={cell} />
                  </td>
                ))}
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(rowSum(r.id))}</td>
                <td className="px-3 py-2">
                  <input
                    inputMode="decimal"
                    placeholder="сума на рік"
                    aria-label={`${r.name}: сума на рік, розкласти на 12 місяців`}
                    className={`${cell} min-w-[7rem]`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        spread(r.id, e.currentTarget.value);
                        e.currentTarget.value = '';
                      }
                    }}
                    onBlur={(e) => {
                      spread(r.id, e.currentTarget.value);
                      e.currentTarget.value = '';
                    }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-line bg-panel font-semibold">
            <tr>
              <td className="sticky left-0 bg-panel px-3 py-2.5">Усього</td>
              {MONTHS_SHORT.map((m, i) => (
                <td key={m} className="px-1 py-2.5 text-right text-xs tabular-nums">{colSum(i) ? Math.round(colSum(i)).toLocaleString('uk-UA') : '—'}</td>
              ))}
              <td className="px-3 py-2.5 text-right tabular-nums">{money(all)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <Alert kind="success">{state.ok}</Alert>}
      <SubmitButton pendingText="Зберігаю…">Зберегти план на {year}</SubmitButton>
    </form>
  );
}
