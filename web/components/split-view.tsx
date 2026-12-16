import type { ReactNode } from 'react';

export type SplitRow = { key: string; left: ReactNode; right: ReactNode };

// Дашборд KAN Talent і Home Talent поруч. Модулі йдуть рядами: модуль KAN і відповідний модуль Home Talent
// стоять в одному рядку і мають однакову висоту (менший розтягується під більший).
// Вигляд (лише KAN / KAN + Home Talent / мій стіл) обирається перемикачем DashboardSwitch.
export function SplitView({ rows, both, controls }: { rows: SplitRow[]; both: boolean; controls?: ReactNode }) {
  const cell = 'flex min-w-0 flex-col [&>*]:flex-1';
  return (
    <div>
      {controls && <div className="mb-3 flex flex-wrap items-center justify-end gap-3">{controls}</div>}
      {both ? (
        <div className="grid gap-5 lg:grid-cols-2 2xl:gap-x-6">
          {rows.filter((r) => r.left || r.right).map((r) => (
            <div key={r.key} className="contents">
              <div className={`${cell} max-lg:order-1`}>{r.left}</div>
              <div data-theme="homehub" className={`${cell} max-lg:order-2`}>
                {r.right}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-5">{rows.map((r) => r.left && <div key={r.key}>{r.left}</div>)}</div>
      )}
    </div>
  );
}
