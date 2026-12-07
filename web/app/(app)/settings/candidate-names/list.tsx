'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { applyCandidateNames } from './actions';

export type NameRow = { id: string; current: string; proposed: string; reason: string; phone: string | null; worker: boolean };

export function NameFixList({ rows }: { rows: NameRow[] }) {
  const router = useRouter();
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.id, r.proposed])));
  const [checked, setChecked] = useState<Set<string>>(() => new Set(rows.map((r) => r.id)));
  const [result, setResult] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const toggle = (id: string) =>
    setChecked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const apply = () =>
    start(async () => {
      const items = rows.filter((r) => checked.has(r.id)).map((r) => ({ id: r.id, name: names[r.id] }));
      const res = await applyCandidateNames(items);
      setResult(`Перейменовано: ${res.done}.${res.failed.length ? ` Не вдалося: ${res.failed.join('; ')}` : ''}`);
      router.refresh();
    });

  if (rows.length === 0) return <p className="text-sm text-ink-soft">У цій частині бази всі назви вже правильні.</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy || checked.size === 0}
          onClick={apply}
          className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent disabled:opacity-50"
        >
          {busy ? 'Перейменовуємо…' : `Перейменувати вибрані (${checked.size})`}
        </button>
        <button type="button" className="text-sm text-ink-soft underline" onClick={() => setChecked(checked.size === rows.length ? new Set() : new Set(rows.map((r) => r.id)))}>
          {checked.size === rows.length ? 'Зняти всі' : 'Вибрати всі'}
        </button>
        {result && <span className="text-sm">{result}</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink-soft">
              <th className="w-8 py-2" />
              <th className="py-2 pr-3">Зараз</th>
              <th className="py-2 pr-3">Стане (можна виправити)</th>
              <th className="py-2 pr-3">Чому</th>
              <th className="py-2">Назва картки</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line align-top">
                <td className="py-2">
                  <input type="checkbox" checked={checked.has(r.id)} onChange={() => toggle(r.id)} className="h-4 w-4" aria-label={`Перейменувати ${r.current}`} />
                </td>
                <td className="py-2 pr-3">
                  <a href={`/candidates/${r.id}`} target="_blank" rel="noopener" className="text-danger line-through decoration-1 hover:underline">
                    {r.current}
                  </a>
                </td>
                <td className="py-2 pr-3">
                  <input
                    value={names[r.id]}
                    onChange={(e) => setNames((n) => ({ ...n, [r.id]: e.target.value }))}
                    className="w-full min-w-56 rounded-lg border border-field-line bg-field px-2 py-1 font-medium"
                  />
                </td>
                <td className="py-2 pr-3 text-xs text-ink-soft">{r.reason}</td>
                <td className="py-2 text-xs text-ink-soft">{r.worker && r.phone ? `${names[r.id]} · ${r.phone}` : names[r.id]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
