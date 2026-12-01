'use client';
import { useState, useTransition } from 'react';
import { Star, X } from 'lucide-react';
import { addSuggestedToVacancy, addToPool, removeFromPool, setCandidateTags } from '@/app/(app)/talent-pool/actions';
import { Alert, Button, Field, Input } from '@/components/ui';

// Редактор тегів кандидата: Enter або кома — додати тег, × — прибрати (зберігається одразу)
export function TagsEditor({ candidateId, initial, canEdit }: { candidateId: string; initial: string[]; canEdit: boolean }) {
  const [tags, setTags] = useState(initial);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const save = (next: string[]) => {
    setTags(next);
    start(async () => {
      const r = await setCandidateTags(candidateId, next);
      setError(r.error ?? null);
    });
  };
  const add = () => {
    const parts = text.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
    if (parts.length) save([...new Set([...tags, ...parts])]);
    setText('');
  };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.length === 0 && !canEdit && <span className="text-sm text-ink-soft">—</span>}
        {tags.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent-strong">
            {t}
            {canEdit && (
              <button type="button" onClick={() => save(tags.filter((x) => x !== t))} aria-label={`Прибрати тег ${t}`} className="hover:text-danger">
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        ))}
        {canEdit && (
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                add();
              }
            }}
            onBlur={add}
            placeholder="+ тег"
            aria-label="Новий тег"
            className="w-28 rounded-full border border-dashed border-field-line bg-transparent px-2.5 py-1 text-xs focus:border-accent-strong focus:outline-none"
          />
        )}
      </div>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

// Кнопка «До перспективних» з короткою формою
export function AddToPoolButton({ candidateId, inPool, vacancies }: { candidateId: string; inPool: boolean; vacancies: { id: string; title: string }[] }) {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState('');
  const [reason, setReason] = useState('');
  const [vac, setVac] = useState('');
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [busy, start] = useTransition();
  if (inPool)
    return (
      <span className="inline-flex items-center gap-2 rounded-xl bg-[#fff6d6] px-4 py-2.5 text-sm font-medium text-[#8a6100]">
        <Star className="h-4 w-4 fill-current" aria-hidden /> У перспективних
      </span>
    );
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-5 py-2.5 text-sm hover:bg-surface">
        <Star className="h-4 w-4" aria-hidden /> До перспективних
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setOpen(false)}>
          <div role="dialog" aria-label="Додати в перспективні" className="w-full max-w-lg space-y-4 rounded-3xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold">Додати в перспективні кандидати</h2>
            <p className="text-sm text-ink-soft">Хороший кандидат, але не під цю пропозицію. Збережемо в окремому розділі, щоб запропонувати, коли з’явиться відповідна вакансія.</p>
            <Field label="На яку роль підходить" htmlFor="tp-role">
              <Input id="tp-role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="Напр.: прораб, інженер ПТВ" maxLength={200} />
            </Field>
            <Field label="Чому перспективний / чому не зараз" htmlFor="tp-reason">
              <textarea
                id="tp-reason"
                rows={3}
                maxLength={2000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-xl border border-field-line bg-field px-3 py-2 text-sm focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15"
              />
            </Field>
            {vacancies.length > 0 && (
              <Field label="З якої вакансії (необов’язково)" htmlFor="tp-vac">
                <select id="tp-vac" value={vac} onChange={(e) => setVac(e.target.value)} className="w-full rounded-xl border border-field-line bg-field px-3 py-2 text-sm">
                  <option value="">—</option>
                  {vacancies.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {msg?.error && <Alert>{msg.error}</Alert>}
            <div className="flex gap-2">
              <Button
                type="button"
                disabled={busy}
                onClick={() =>
                  start(async () => {
                    const r = await addToPool(candidateId, role, reason, vac || null);
                    setMsg(r);
                    if (!r.error) setOpen(false);
                  })
                }
              >
                {busy ? '…' : 'Додати'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Скасувати
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function RemoveFromPoolButton({ entryId }: { entryId: string }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          const why = window.prompt('Чому прибираємо з перспективних? (наприклад: працевлаштований, вже не актуальний)');
          if (why === null) return;
          start(async () => setError((await removeFromPool(entryId, why)).error ?? null));
        }}
        className="text-xs text-ink-soft underline hover:text-danger"
      >
        {busy ? '…' : 'прибрати'}
      </button>
      {error && <span className="ml-2 text-xs text-danger">{error}</span>}
    </span>
  );
}

export function AddSuggestedButton({ vacancyId, candidateId }: { vacancyId: string; candidateId: string }) {
  const [busy, start] = useTransition();
  const [state, setState] = useState<{ ok?: string; error?: string } | null>(null);
  if (state?.ok) return <span className="text-xs font-medium text-ok">✓ додано</span>;
  return (
    <span className="text-right">
      <button
        type="button"
        disabled={busy}
        onClick={() => start(async () => setState(await addSuggestedToVacancy(vacancyId, candidateId)))}
        className="rounded-lg bg-accent px-2.5 py-1 text-xs font-semibold text-on-accent disabled:opacity-50"
      >
        {busy ? '…' : '+ у вакансію'}
      </button>
      {state?.error && <span className="block text-[11px] text-danger">{state.error}</span>}
    </span>
  );
}
