'use client';
import { useState, useTransition } from 'react';
import { UserRoundPlus } from 'lucide-react';
import { transferCandidate } from '@/app/(app)/candidates/actions';
import { Alert, Button, Field, Select } from '@/components/ui';

type Colleague = { id: string; name: string };
type Vac = { id: string; title: string; recruiter_id: string | null };

// Передати кандидата колезі: новий відповідальний, за бажанням — одразу у вакансію колеги
export function TransferCandidate({ candidateId, colleagues, vacancies }: { candidateId: string; colleagues: Colleague[]; vacancies: Vac[] }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [vacancy, setVacancy] = useState('');
  const [comment, setComment] = useState('');
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [busy, start] = useTransition();
  const theirs = vacancies.filter((v) => v.recruiter_id === to);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setMsg(null);
        }}
        className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-5 py-2.5 text-sm hover:bg-surface"
      >
        <UserRoundPlus className="h-4 w-4" aria-hidden /> Передати колезі
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setOpen(false)}>
          <div role="dialog" aria-label="Передати кандидата колезі" className="w-full max-w-lg space-y-4 rounded-3xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold">Передати кандидата колезі</h2>
            <Field label="Кому" htmlFor="tr-to">
              <Select
                id="tr-to"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setVacancy('');
                }}
              >
                <option value="">— оберіть рекрутера —</option>
                {colleagues.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="У вакансію колеги (необов’язково)" htmlFor="tr-vac" hint="Кандидат з’явиться в її воронці з позначкою, що його передали ви">
              <Select id="tr-vac" value={vacancy} onChange={(e) => setVacancy(e.target.value)} disabled={!to}>
                <option value="">— лише змінити відповідального —</option>
                {theirs.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Коментар для колеги" htmlFor="tr-comment">
              <textarea
                id="tr-comment"
                rows={3}
                maxLength={1000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Чому передаєте, що вже з’ясували…"
                className="w-full rounded-xl border border-field-line bg-field px-3 py-2 text-sm focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15"
              />
            </Field>
            {msg?.error && <Alert>{msg.error}</Alert>}
            {msg?.ok && <Alert kind="success">{msg.ok}</Alert>}
            <div className="flex gap-2">
              <Button
                type="button"
                disabled={busy || !to || Boolean(msg?.ok)}
                onClick={() => start(async () => setMsg(await transferCandidate(candidateId, to, vacancy || null, comment)))}
              >
                {busy ? 'Передаємо…' : 'Передати'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {msg?.ok ? 'Закрити' : 'Скасувати'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
