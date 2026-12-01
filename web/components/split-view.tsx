'use client';
import { useState, type ReactNode } from 'react';

export type SplitRow = { key: string; left: ReactNode; right: ReactNode };

// Дашборд KAN Talent і HomeHub поруч. Модулі йдуть рядами: модуль KAN і відповідний модуль HomeHub
// стоять в одному рядку і мають однакову висоту (менший розтягується під більший).
// Перемикач лише ховає/показує HomeHub — без переходу на іншу сторінку.
export function SplitView({ rows, showRight, intro }: { rows: SplitRow[]; showRight: boolean; intro?: ReactNode }) {
  const [both, setBoth] = useState(true);
  const cell = 'flex min-w-0 flex-col [&>*]:flex-1';
  if (!showRight) {
    return (
      <div className="space-y-5">
        {intro}
        {rows.map((r) => r.left && <div key={r.key}>{r.left}</div>)}
      </div>
    );
  }
  const btn = (active: boolean) =>
    `h-9 rounded-full px-4 text-sm font-semibold transition-colors ${active ? 'bg-accent text-on-accent' : 'text-ink-soft hover:bg-panel'}`;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        {intro}
        <div className="inline-flex h-11 items-center gap-1 rounded-full bg-white p-1 shadow-card" role="group" aria-label="Вигляд дашборда">
          <button type="button" aria-pressed={!both} onClick={() => setBoth(false)} className={btn(!both)}>
            Лише KAN Talent
          </button>
          <button type="button" aria-pressed={both} onClick={() => setBoth(true)} className={btn(both)}>
            KAN + HomeHub
          </button>
        </div>
      </div>
      {both ? (
        <div className="grid gap-5 lg:grid-cols-2 2xl:gap-x-6">
          {rows.map((r) => (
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
