'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { UserMinus } from 'lucide-react';
import { saveDismissal } from '@/app/(app)/candidates/dismissal-actions';
import { DISMISSAL_REASONS, reasonsText, workedText } from '@/lib/dismissals';

export type DismissalData = { dismissed_on: string | null; dismissal_reasons: string[]; dismissal_other: string | null; dismissal_note: string | null };

const FIELD = 'w-full rounded-xl border border-field-line bg-field px-3 py-2 text-sm focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15';

const kyivDate = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' });
const uaDate = (d: string) => d.split('-').reverse().join('.');

// «Звільнено» на вакансії, де кандидат працевлаштований: дата, причини, «Інша» зі своїм текстом, коментар.
export function CandidateDismissal({ applicationId, candidateId, hiredAt, initial, canEdit }: { applicationId: string; candidateId: string; hiredAt: string; initial: DismissalData; canEdit: boolean }) {
  const router = useRouter();
  const today = kyivDate(new Date().toISOString());
  const hiredOn = kyivDate(hiredAt);
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(initial.dismissed_on ?? today);
  const [reasons, setReasons] = useState<string[]>(initial.dismissal_reasons ?? []);
  const [other, setOther] = useState(initial.dismissal_other ?? '');
  const [note, setNote] = useState(initial.dismissal_note ?? '');
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [busy, start] = useTransition();

  const dismissed = initial.dismissed_on;
  const run = (input: Parameters<typeof saveDismissal>[2]) =>
    start(async () => {
      const r = await saveDismissal(applicationId, candidateId, input);
      setMsg(r);
      if (!r.error) {
        setOpen(false);
        if (!input) {
          setDate(today);
          setReasons([]);
          setOther('');
          setNote('');
        }
        router.refresh();
      }
    });
  const toggle = (code: string) => setReasons((rs) => (rs.includes(code) ? rs.filter((r) => r !== code) : [...rs, code]));

  return (
    <div className="mt-2">
      {dismissed && !open && (
        <div className="rounded-xl bg-danger-soft px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-danger">Звільнено {uaDate(dismissed)}</span>
            <span className="text-danger">· {reasonsText(initial.dismissal_reasons, initial.dismissal_other)}</span>
            <span className="text-ink-soft">· пропрацював(ла) {workedText(hiredAt, dismissed)}</span>
          </div>
          {initial.dismissal_note && <p className="mt-1 whitespace-pre-wrap text-ink-soft">«{initial.dismissal_note}»</p>}
          {canEdit && (
            <div className="mt-1.5 flex gap-3">
              <button type="button" disabled={busy} onClick={() => { setOpen(true); setMsg(null); }} className="text-ink-soft underline hover:text-ink">
                Змінити
              </button>
              <button type="button" disabled={busy} onClick={() => run(null)} className="text-ink-soft underline hover:text-ink">
                Зняти позначку
              </button>
            </div>
          )}
        </div>
      )}
      {!dismissed && !open && canEdit && (
        <button
          type="button"
          onClick={() => { setOpen(true); setMsg(null); }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-danger-soft px-3 py-1.5 text-xs font-semibold text-danger hover:brightness-95"
        >
          <UserMinus className="h-3.5 w-3.5" aria-hidden /> Звільнено…
        </button>
      )}
      {open && (
        <div className="rounded-2xl border-2 border-accent/60 bg-white p-3 text-sm">
          <p className="font-semibold">Звільнення кандидата</p>
          <label className="mt-2 block">
            <span className="mb-1 block text-xs text-ink-soft">Дата звільнення</span>
            <input type="date" value={date} min={hiredOn} onChange={(e) => setDate(e.target.value)} className={`${FIELD} max-w-[11rem]`} />
          </label>
          <fieldset className="mt-3">
            <legend className="mb-1.5 text-xs text-ink-soft">Причина (можна кілька)</legend>
            <div className="flex flex-wrap gap-1.5">
              {DISMISSAL_REASONS.map(([code, label]) => (
                <label
                  key={code}
                  className="entity-chip cursor-pointer rounded-full border border-field-line bg-field px-3 py-1 text-xs has-[:checked]:border-accent has-[:checked]:bg-accent has-[:checked]:font-semibold has-[:checked]:text-on-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40"
                >
                  <input type="checkbox" className="sr-only" checked={reasons.includes(code)} onChange={() => toggle(code)} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          {reasons.includes('other') && (
            <input
              value={other}
              maxLength={300}
              autoFocus
              onChange={(e) => setOther(e.target.value)}
              placeholder="Інша причина: напр., графік без вихідних"
              aria-label="Інша причина"
              className={`${FIELD} mt-2`}
            />
          )}
          <label className="mt-3 block">
            <span className="mb-1 block text-xs text-ink-soft">Коментар (необовʼязково)</span>
            <textarea value={note} maxLength={1000} rows={2} onChange={(e) => setNote(e.target.value)} className={FIELD} />
          </label>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || !reasons.length || !date}
              onClick={() => run({ date, reasons, other, note })}
              className="rounded-xl bg-accent px-4 py-1.5 font-medium text-on-accent hover:bg-accent-strong disabled:opacity-50"
            >
              Зберегти
            </button>
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setMsg(null); }} className="px-2 py-1.5 text-ink-soft underline">
              Скасувати
            </button>
          </div>
        </div>
      )}
      {msg?.error && <p className="mt-1 text-xs text-danger">{msg.error}</p>}
      {msg?.ok && !open && <p className="mt-1 text-xs text-ink-soft">{msg.ok}</p>}
    </div>
  );
}
