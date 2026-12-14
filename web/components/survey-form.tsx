'use client';
import { useState, useTransition } from 'react';
import type { AQuestion, Answers } from '@/lib/adaptation';

// Форма анкети адаптації (і для працівника за посиланням, і для HR, який заповнює за працівника)
export function SurveyForm({
  questions,
  submit,
  doneText,
  askName = false,
  nameLabel = 'Ваше ім’я та прізвище',
}: {
  questions: AQuestion[];
  submit: (answers: Answers, name: string) => Promise<{ ok?: string; error?: string }>;
  doneText: string;
  askName?: boolean;
  nameLabel?: string;
}) {
  const [answers, setAnswers] = useState<Answers>({});
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, start] = useTransition();
  const set = (id: string, v: string | number) => setAnswers((a) => ({ ...a, [id]: v }));

  if (done) return <div className="rounded-3xl bg-white p-8 text-center text-lg font-semibold shadow-card">{doneText}</div>;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await submit(answers, name);
          if (r.error) setError(r.error);
          else setDone(true);
        });
      }}
    >
      {askName && (
        <div className="rounded-3xl bg-white p-5 shadow-card">
          <label htmlFor="respondent-name" className="mb-3 block font-semibold">
            {nameLabel}
            <span className="text-danger"> *</span>
          </label>
          <input
            id="respondent-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={200}
            autoComplete="name"
            className="w-full rounded-xl border border-field-line bg-field px-3 py-2.5 text-sm focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15"
          />
        </div>
      )}
      {questions.map((q, i) => (
        <fieldset key={q.id} className="rounded-3xl bg-white p-5 shadow-card">
          <legend className="sr-only">{q.text}</legend>
          <p className="mb-3 font-semibold">
            {i + 1}. {q.text}
            {(q.required ?? q.kind !== 'text') && <span className="text-danger"> *</span>}
          </p>
          {q.kind === 'scale' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink-soft">зовсім ні</span>
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n} className={`flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border text-base font-semibold ${answers[q.id] === n ? 'border-accent-strong bg-accent text-on-accent' : 'border-field-line bg-field hover:bg-accent-soft'}`}>
                  <input type="radio" name={q.id} value={n} className="sr-only" checked={answers[q.id] === n} onChange={() => set(q.id, n)} />
                  {n}
                </label>
              ))}
              <span className="text-xs text-ink-soft">повністю так</span>
            </div>
          )}
          {q.kind === 'yesno' && (
            <div className="flex gap-2">
              {[
                ['yes', 'Так'],
                ['no', 'Ні'],
              ].map(([v, l]) => (
                <label key={v} className={`cursor-pointer rounded-xl border px-5 py-2 ${answers[q.id] === v ? 'border-accent-strong bg-accent text-on-accent' : 'border-field-line bg-field hover:bg-accent-soft'}`}>
                  <input type="radio" name={q.id} value={v} className="sr-only" checked={answers[q.id] === v} onChange={() => set(q.id, v)} />
                  {l}
                </label>
              ))}
            </div>
          )}
          {q.kind === 'choice' && (
            <div className="flex flex-wrap gap-2">
              {q.options.map((o) => (
                <label key={o} className={`cursor-pointer rounded-xl border px-4 py-2 ${answers[q.id] === o ? 'border-accent-strong bg-accent text-on-accent' : 'border-field-line bg-field hover:bg-accent-soft'}`}>
                  <input type="radio" name={q.id} value={o} className="sr-only" checked={answers[q.id] === o} onChange={() => set(q.id, o)} />
                  {o}
                </label>
              ))}
            </div>
          )}
          {q.kind === 'text' && (
            <textarea
              rows={4}
              maxLength={3000}
              value={(answers[q.id] as string) ?? ''}
              onChange={(e) => set(q.id, e.target.value)}
              className="w-full rounded-xl border border-field-line bg-field px-3 py-2 text-sm focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15"
            />
          )}
        </fieldset>
      ))}
      {error && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}
      <button type="submit" disabled={busy} className="rounded-xl bg-accent px-6 py-3 font-semibold text-on-accent disabled:opacity-50">
        {busy ? 'Надсилаємо…' : 'Надіслати відповіді'}
      </button>
    </form>
  );
}
