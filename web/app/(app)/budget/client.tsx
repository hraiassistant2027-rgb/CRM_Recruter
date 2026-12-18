'use client';
import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { Trash2 } from 'lucide-react';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { money } from '@/lib/ad-costs';
import type { FormState } from '@/lib/form-state';
import { deleteEstimateItem, deleteFunding, saveEstimateItem, saveFunding } from './actions';

// Блок «Бюджет заходу» на сторінці проєкту участі (кошторис і транші). Решта бюджету — у kf.tsx.
type Opt = { id: string; name: string };

function Msg({ state }: { state: FormState }) {
  if (state.error) return <Alert>{state.error}</Alert>;
  if (state.ok) return <p className="text-sm text-ok" role="status">{state.ok}</p>;
  return null;
}

const numeric = (s: string) => s.replace(',', '.').replace(/[^\d.]/g, '');

// ---------------------------------------------------------------------
// Кошторис заходу
// ---------------------------------------------------------------------
export function EstimateItemForm({ projectId, parents, item, onDone }: { projectId: string; parents: Opt[]; item?: { id: string; parent_id: string | null; title: string; quantity: number | null; unit_price: number | null; planned: number }; onDone?: () => void }) {
  const [state, action] = useActionState<FormState, FormData>(saveEstimateItem, {});
  const [qty, setQty] = useState(item?.quantity != null ? String(item.quantity) : '');
  const [price, setPrice] = useState(item?.unit_price != null ? String(item.unit_price) : '');
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) {
      if (!item) {
        formRef.current?.reset();
        setQty('');
        setPrice('');
      }
      onDone?.();
    }
  }, [state, item, onDone]);
  const auto = Number(qty) > 0 && price !== '' ? Number(qty) * Number(price) : null;
  const p = item?.id ?? 'new';
  return (
    <form ref={formRef} action={action} className="space-y-3">
      <input type="hidden" name="project_id" value={projectId} />
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_6rem_8rem_9rem]">
        <Field label="Стаття" htmlFor={`et-${p}`}>
          <Input id={`et-${p}`} name="title" defaultValue={item?.title ?? ''} required maxLength={300} placeholder="Поліграфія" />
        </Field>
        <Field label="Входить у статтю" htmlFor={`ep-${p}`}>
          <Select id={`ep-${p}`} name="parent_id" defaultValue={item?.parent_id ?? ''}>
            <option value="">— це основна стаття —</option>
            {parents.filter((x) => x.id !== item?.id).map((x) => (
              <option key={x.id} value={x.id}>{x.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Кількість" htmlFor={`eq-${p}`}>
          <Input id={`eq-${p}`} name="quantity" inputMode="decimal" value={qty} onChange={(e) => setQty(numeric(e.target.value))} />
        </Field>
        <Field label="Ціна, грн" htmlFor={`ec-${p}`}>
          <Input id={`ec-${p}`} name="unit_price" inputMode="decimal" value={price} onChange={(e) => setPrice(numeric(e.target.value))} />
        </Field>
        <Field label="План, грн" htmlFor={`ea-${p}`} hint={auto != null ? 'кількість × ціна' : undefined}>
          {auto != null ? (
            <Input id={`ea-${p}`} value={money(auto)} readOnly />
          ) : (
            <Input id={`ea-${p}`} name="planned" inputMode="decimal" defaultValue={item ? String(item.planned) : ''} placeholder="15000" />
          )}
        </Field>
      </div>
      <Msg state={state} />
      <div className="flex gap-2">
        <SubmitButton variant={item ? 'primary' : 'secondary'} pendingText="…">{item ? 'Зберегти статтю' : 'Додати статтю'}</SubmitButton>
        {onDone && item && (
          <Button type="button" variant="ghost" onClick={onDone}>Скасувати</Button>
        )}
      </div>
    </form>
  );
}

export function EstimateItemActions({ projectId, parents, item }: { projectId: string; parents: Opt[]; item: { id: string; parent_id: string | null; title: string; quantity: number | null; unit_price: number | null; planned: number } }) {
  const [edit, setEdit] = useState(false);
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<FormState>({});
  if (edit) return <div className="rounded-2xl bg-panel p-3 text-left"><EstimateItemForm projectId={projectId} parents={parents} item={item} onDone={() => setEdit(false)} /></div>;
  return (
    <span className="inline-flex items-center gap-2 print:hidden">
      <button type="button" className="text-xs text-accent-strong underline" onClick={() => setEdit(true)}>змінити</button>
      <button type="button" disabled={busy} aria-label={`Видалити «${item.title}»`} className="rounded-lg p-1 text-ink-soft hover:bg-danger-soft hover:text-danger" onClick={() => window.confirm(`Видалити «${item.title}»${item.parent_id ? '' : ' разом з підстаттями'}?`) && start(async () => setMsg(await deleteEstimateItem(item.id, projectId)))}>
        <Trash2 className="h-4 w-4" />
      </button>
      {msg.error && <span className="text-xs text-danger">{msg.error}</span>}
    </span>
  );
}

export function FundingForm({ projectId, today }: { projectId: string; today: string }) {
  const [state, action] = useActionState<FormState, FormData>(saveFunding, {});
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);
  return (
    <form ref={formRef} action={action} className="space-y-3">
      <input type="hidden" name="project_id" value={projectId} />
      <div className="grid gap-3 md:grid-cols-[10rem_8rem_9rem_minmax(0,1fr)_minmax(0,1fr)]">
        <Field label="Що" htmlFor={`fk-${projectId}`}>
          <Select id={`fk-${projectId}`} name="kind" defaultValue="income">
            <option value="income">Надходження (транш)</option>
            <option value="refund">Повернення</option>
          </Select>
        </Field>
        <Field label="Сума, грн" htmlFor={`fa-${projectId}`}>
          <Input id={`fa-${projectId}`} name="amount" inputMode="decimal" required />
        </Field>
        <Field label="Дата" htmlFor={`fd-${projectId}`}>
          <Input id={`fd-${projectId}`} type="date" name="received_on" defaultValue={today} required />
        </Field>
        <Field label="Від кого / кому" htmlFor={`fs-${projectId}`}>
          <Input id={`fs-${projectId}`} name="source" maxLength={200} placeholder="партнер, фінвідділ, вуз" />
        </Field>
        <Field label="Коментар" htmlFor={`fc-${projectId}`}>
          <Input id={`fc-${projectId}`} name="comment" maxLength={1000} placeholder="на поліграфію" />
        </Field>
      </div>
      <Msg state={state} />
      <SubmitButton variant="secondary" pendingText="…">Записати</SubmitButton>
    </form>
  );
}

export function DeleteFunding({ id, projectId }: { id: string; projectId: string }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  return (
    <span className="inline-flex items-center gap-2 print:hidden">
      <button type="button" disabled={busy} aria-label="Видалити запис" className="rounded-lg p-1 text-ink-soft hover:bg-danger-soft hover:text-danger" onClick={() => window.confirm('Видалити цей запис?') && start(async () => setErr((await deleteFunding(id, projectId)).error ?? ''))}>
        <Trash2 className="h-4 w-4" />
      </button>
      {err && <span className="text-xs text-danger">{err}</span>}
    </span>
  );
}
