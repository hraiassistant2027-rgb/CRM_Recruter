'use client';
import Link from '@/components/link';
import { useActionState, useState, useTransition } from 'react';
import { Pencil, Plus, Upload } from 'lucide-react';
import { deleteStudent, importStudents, saveStudent, setStudentStatus, studentToCandidate } from './actions';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { initialFormState } from '@/lib/form-state';
import { INTERESTS, STUDENT_STATUSES, UNIVERSITIES, type Student } from '@/lib/students';

const AREA = 'w-full rounded-xl border border-field-line bg-field px-3 py-2 text-sm focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15';

export function StudentDialog({ student }: { student?: Student }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(saveStudent, initialFormState);
  const [uni, setUni] = useState(student?.university ?? 'knuba');
  const s = student;
  return (
    <>
      {s ? (
        <button type="button" onClick={() => setOpen(true)} className="rounded-lg p-1.5 text-ink-soft hover:bg-panel hover:text-ink" aria-label="Редагувати" title="Редагувати">
          <Pencil className="h-4 w-4" />
        </button>
      ) : (
        <Button type="button" onClick={() => setOpen(true)}>
          <Plus className="mr-1 inline h-4 w-4" aria-hidden /> Додати студента
        </Button>
      )}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setOpen(false)}>
          <form
            action={action}
            className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-bold">{s ? 'Студент' : 'Новий студент'}</h2>
            {s && <input type="hidden" name="id" value={s.id} />}
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="ПІБ *" htmlFor="st-name">
                <Input id="st-name" name="full_name" defaultValue={s?.full_name} required maxLength={200} />
              </Field>
              <Field label="Університет" htmlFor="st-uni">
                <Select id="st-uni" name="university" value={uni} onChange={(e) => setUni(e.target.value)}>
                  {Object.entries(UNIVERSITIES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
              {uni === 'other' && (
                <Field label="Назва університету" htmlFor="st-uo">
                  <Input id="st-uo" name="university_other" defaultValue={s?.university_other ?? ''} maxLength={200} />
                </Field>
              )}
              <Field label="Факультет / інститут" htmlFor="st-fac">
                <Input id="st-fac" name="faculty" defaultValue={s?.faculty ?? ''} maxLength={200} />
              </Field>
              <Field label="Спеціальність" htmlFor="st-spec">
                <Input id="st-spec" name="specialty" defaultValue={s?.specialty ?? ''} maxLength={200} />
              </Field>
              <Field label="Курс" htmlFor="st-course">
                <Input id="st-course" name="course" inputMode="numeric" defaultValue={s?.course ?? ''} />
              </Field>
              <Field label="Рік випуску" htmlFor="st-year">
                <Input id="st-year" name="graduation_year" inputMode="numeric" defaultValue={s?.graduation_year ?? ''} />
              </Field>
              <Field label="Телефон" htmlFor="st-phone">
                <Input id="st-phone" name="phone" defaultValue={s?.phone ?? ''} maxLength={32} />
              </Field>
              <Field label="Email" htmlFor="st-email">
                <Input id="st-email" name="email" type="email" defaultValue={s?.email ?? ''} maxLength={200} />
              </Field>
              <Field label="Месенджер для зв’язку" htmlFor="st-msg">
                <Select id="st-msg" name="messenger" defaultValue={s?.messenger ?? ''}>
                  <option value="">—</option>
                  {['Telegram', 'Viber', 'WhatsApp', 'Телефонний дзвінок'].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  {s?.messenger && !['Telegram', 'Viber', 'WhatsApp', 'Телефонний дзвінок'].includes(s.messenger) && <option value={s.messenger}>{s.messenger}</option>}
                </Select>
              </Field>
              <Field label="Звідки (ярмарок / захід)" htmlFor="st-event">
                <Input id="st-event" name="event" defaultValue={s?.event ?? ''} maxLength={200} placeholder="напр. Ярмарок вакансій КНУБА, березень 2025" />
              </Field>
              <Field label="Посилання на резюме" htmlFor="st-cv">
                <Input id="st-cv" name="resume_url" type="url" defaultValue={s?.resume_url ?? ''} maxLength={1000} placeholder="https://" />
              </Field>
              <Field label="Що цікавить" htmlFor="st-int">
                <Select id="st-int" name="interest" defaultValue={s?.interest ?? 'job'}>
                  {Object.entries(INTERESTS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Статус" htmlFor="st-status">
                <Select id="st-status" name="status" defaultValue={s?.status ?? 'new'}>
                  {Object.entries(STUDENT_STATUSES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="consent_given" defaultChecked={s?.consent_given ?? false} className="h-4 w-4 accent-[var(--color-accent)]" />
              Є згода на обробку персональних даних
            </label>
            <Field label="Про себе / нотатки" htmlFor="st-notes">
              <textarea id="st-notes" name="notes" rows={3} defaultValue={s?.notes ?? ''} maxLength={5000} className={AREA} />
            </Field>
            {state.error && <Alert>{state.error}</Alert>}
            {state.ok && <Alert kind="success">{state.ok}</Alert>}
            <div className="flex gap-2">
              <SubmitButton pendingText="Зберігаємо…">Зберегти</SubmitButton>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Закрити
              </Button>
              {s && (
                <Button
                  type="button"
                  variant="ghost"
                  className="ml-auto text-danger"
                  onClick={async () => {
                    if (window.confirm(`Видалити ${s.full_name} з бази студентів?`)) {
                      await deleteStudent(s.id);
                      setOpen(false);
                    }
                  }}
                >
                  Видалити
                </Button>
              )}
            </div>
          </form>
        </div>
      )}
    </>
  );
}

export function ImportStudents() {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(importStudents, initialFormState);
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen((v) => !v)}>
        <Upload className="mr-1 inline h-4 w-4" aria-hidden /> Імпорт з Excel
      </Button>
      {open && (
        <form action={action} className="mt-3 w-full space-y-2 rounded-2xl bg-panel p-4 text-sm">
          <p className="text-ink-soft">
            Файл <b>.xlsx</b> або <b>.csv</b>. Перший рядок — заголовки стовпців: <b>ПІБ</b> (обов’язково), Університет / Джерело, Факультет, Спеціальність, Курс,
            Рік випуску, Телефон, Email, Месенджер, Позначка часу, Про себе, Файл резюме (посилання), Згода, Зауваження. Порядок стовпців будь-який. Тестові записи
            пропускаються, повторні анкети однієї людини зливаються в одну картку, а ті, хто вже є в базі, не дублюються.
          </p>
          <input type="file" name="file" accept=".xlsx,.csv" required className="block text-sm" />
          <SubmitButton pendingText="Імпортуємо…">Імпортувати</SubmitButton>
          {state.error && <Alert>{state.error}</Alert>}
          {state.ok && <Alert kind="success">{state.ok}</Alert>}
        </form>
      )}
    </>
  );
}

export function StatusSelect({ id, value }: { id: string; value: string }) {
  const [v, setV] = useState(value);
  const [, start] = useTransition();
  return (
    <select
      value={v}
      aria-label="Статус"
      onChange={(e) => {
        setV(e.target.value);
        start(async () => {
          await setStudentStatus(id, e.target.value);
        });
      }}
      className="rounded-lg border border-field-line bg-field px-2 py-1 text-xs"
    >
      {Object.entries(STUDENT_STATUSES).map(([k, label]) => (
        <option key={k} value={k}>
          {label}
        </option>
      ))}
    </select>
  );
}

export function ToCandidate({ id, candidateId }: { id: string; candidateId: string | null }) {
  const [cid, setCid] = useState(candidateId);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (cid)
    return (
      <Link href={`/candidates/${cid}`} className="text-xs font-medium text-accent-strong underline">
        картка кандидата →
      </Link>
    );
  return (
    <span>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const r = await studentToCandidate(id);
            if (r.candidateId) setCid(r.candidateId);
            setError(r.error ?? null);
          })
        }
        className="rounded-lg bg-accent px-2.5 py-1 text-xs font-semibold text-on-accent disabled:opacity-50"
      >
        {busy ? '…' : 'У кандидати'}
      </button>
      {error && <span className="block text-[11px] text-danger">{error}</span>}
    </span>
  );
}
