'use client';
import { useState, useTransition } from 'react';
import { AlertTriangle } from 'lucide-react';
import { saveCriticalIssue } from '@/app/(app)/vacancies/actions';

// Блок «Критична проблема» у картці вакансії. Збережена проблема одразу видна
// на дашборді у «Вакансії під ризиком».
export function VacancyCriticalIssue({ vacancyId, initial, since, canEdit }: { vacancyId: string; initial: string | null; since: string | null; canEdit: boolean }) {
  const [saved, setSaved] = useState(initial ?? '');
  const [text, setText] = useState(initial ?? '');
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [busy, start] = useTransition();

  if (!saved && !canEdit) return null;

  const save = (value: string) =>
    start(async () => {
      const r = await saveCriticalIssue(vacancyId, value);
      setMsg(r);
      if (!r.error) {
        setSaved(value.trim());
        setText(value.trim());
        setEditing(false);
      }
    });

  const sinceLabel = since ? new Date(since).toLocaleDateString('uk-UA', { timeZone: 'Europe/Kyiv' }) : null;

  if (!saved && !editing)
    return (
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
        <button
          type="button"
          onClick={() => { setEditing(true); setMsg(null); }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-ink-soft hover:bg-surface hover:text-ink"
        >
          <AlertTriangle className="h-4 w-4 text-danger" aria-hidden /> Додати критичну проблему
        </button>
        {msg?.ok && <span className="text-xs text-ink-soft">{msg.ok}</span>}
      </div>
    );

  return (
    <div className="mt-4 rounded-2xl border border-danger/30 bg-danger-soft p-3 text-sm">
      <p className="mb-1 flex items-center gap-1.5 font-semibold text-danger">
        <AlertTriangle className="h-4 w-4" aria-hidden /> Критична проблема
        {sinceLabel && saved && !editing && <span className="font-normal text-ink-soft">· з {sinceLabel}</span>}
      </p>
      {editing ? (
        <>
          <textarea
            value={text}
            maxLength={500}
            rows={3}
            autoFocus
            aria-label="Критична проблема"
            placeholder="Що заважає закрити вакансію? Напр.: замовник не погоджує зарплату, немає житла для працівників…"
            onChange={(e) => setText(e.target.value)}
            className="w-full rounded-xl border border-field-line bg-white px-3 py-2 focus:border-accent-strong focus:outline-none focus:ring-4 focus:ring-accent/15"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || !text.trim()}
              onClick={() => save(text)}
              className="rounded-xl bg-accent px-4 py-1.5 font-medium text-on-accent hover:bg-accent-strong disabled:opacity-50"
            >
              Зберегти
            </button>
            <button type="button" disabled={busy} onClick={() => { setEditing(false); setText(saved); setMsg(null); }} className="px-2 py-1.5 text-ink-soft underline">
              Скасувати
            </button>
            <span className="ml-auto text-xs text-ink-soft">{text.length}/500</span>
          </div>
        </>
      ) : (
        <>
          <p className="whitespace-pre-wrap">{saved}</p>
          {canEdit && (
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
              <button type="button" disabled={busy} onClick={() => { setEditing(true); setMsg(null); }} className="text-ink-soft underline hover:text-ink">
                Змінити
              </button>
              <button type="button" disabled={busy} onClick={() => save('')} className="text-ink-soft underline hover:text-ink">
                Проблему вирішено — прибрати
              </button>
            </div>
          )}
        </>
      )}
      {msg?.error && <p className="mt-1 text-xs text-danger">{msg.error}</p>}
      {msg?.ok && !editing && <p className="mt-1 text-xs text-ink-soft">{msg.ok}</p>}
    </div>
  );
}
