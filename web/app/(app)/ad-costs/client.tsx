'use client';
import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { Trash2 } from 'lucide-react';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { money, type AdInvoice } from '@/lib/ad-costs';
import type { FormState } from '@/lib/form-state';
import { addPublication, deleteInvoice, deletePublication, saveInvoice } from './actions';

type Opt = { id: string; name: string };

export function InvoiceForm({ invoice, sources, entities, today, onDone }: { invoice?: AdInvoice; sources: Opt[]; entities: Opt[]; today: string; onDone?: () => void }) {
  const [state, action] = useActionState<FormState, FormData>(saveInvoice, {});
  const [kind, setKind] = useState(invoice?.kind ?? 'package');
  const [amount, setAmount] = useState(invoice ? String(invoice.amount) : '');
  const [count, setCount] = useState(invoice?.publications ? String(invoice.publications) : '');
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) {
      if (!invoice) {
        formRef.current?.reset();
        setAmount('');
        setCount('');
      }
      onDone?.();
    }
  }, [state, invoice, onDone]);
  const unit = kind === 'package' && Number(amount) > 0 && Number(count) > 0 ? Number(amount) / Number(count) : null;
  const p = invoice?.id ?? 'new';
  return (
    <form ref={formRef} action={action} className="space-y-4">
      {invoice && <input type="hidden" name="id" value={invoice.id} />}
      <div className="inline-flex rounded-2xl bg-panel p-1">
        {(['package', 'subscription'] as const).map((k) => (
          <label key={k} className={`cursor-pointer rounded-xl px-4 py-2 text-sm font-semibold ${kind === k ? 'bg-white text-ink shadow-card' : 'text-ink-soft'}`}>
            <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
            {k === 'package' ? 'Пакет публікацій' : 'Підписка за період'}
          </label>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Сайт / джерело" htmlFor={`src-${p}`} hint="Список — у Налаштування → Довідники → Джерела">
          <Select id={`src-${p}`} name="source_id" defaultValue={invoice?.source_id ?? ''} required>
            <option value="">— оберіть —</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Сума рахунку, грн" htmlFor={`amt-${p}`}>
          <Input id={`amt-${p}`} name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(',', '.').replace(/\s/g, ''))} required placeholder="100000" />
        </Field>
        <Field label="Дата оплати" htmlFor={`paid-${p}`}>
          <Input id={`paid-${p}`} type="date" name="paid_on" defaultValue={invoice?.paid_on ?? today} required />
        </Field>
        {kind === 'package' ? (
          <>
            <Field label="Публікацій у пакеті" htmlFor={`cnt-${p}`} hint={unit ? `Ціна однієї публікації: ${money(unit)}` : 'Ціна однієї публікації порахується сама'}>
              <Input id={`cnt-${p}`} name="publications" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} required placeholder="60" />
            </Field>
            <Field label="Пакет діє до" htmlFor={`valid-${p}`} hint="Після цієї дати невикористані публікації «згоряють»">
              <Input id={`valid-${p}`} type="date" name="valid_until" defaultValue={invoice?.valid_until ?? ''} />
            </Field>
          </>
        ) : (
          <>
            <Field label="Підписка з" htmlFor={`pf-${p}`}>
              <Input id={`pf-${p}`} type="date" name="period_from" defaultValue={invoice?.period_from ?? today} required />
            </Field>
            <Field label="Підписка по" htmlFor={`pt-${p}`} hint="Сума ділиться між публікаціями, зробленими за підпискою">
              <Input id={`pt-${p}`} type="date" name="period_to" defaultValue={invoice?.period_to ?? ''} required />
            </Field>
          </>
        )}
        <Field label="Платник (юрособа)" htmlFor={`le-${p}`}>
          <Select id={`le-${p}`} name="legal_entity_id" defaultValue={invoice?.legal_entity_id ?? ''}>
            <option value="">— не вказано —</option>
            {entities.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Номер рахунку" htmlFor={`num-${p}`}>
          <Input id={`num-${p}`} name="number" defaultValue={invoice?.number ?? ''} maxLength={100} />
        </Field>
        <Field label="Коментар" htmlFor={`com-${p}`}>
          <Input id={`com-${p}`} name="comment" defaultValue={invoice?.comment ?? ''} maxLength={1000} placeholder="напр. «підняття у топ»" />
        </Field>
      </div>
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <p className="text-sm text-ok">{state.ok}</p>}
      <div className="flex gap-2">
        <SubmitButton pendingText="Зберігаю…">{invoice ? 'Зберегти рахунок' : 'Додати рахунок'}</SubmitButton>
        {onDone && invoice && (
          <Button type="button" variant="ghost" onClick={onDone}>Скасувати</Button>
        )}
      </div>
    </form>
  );
}

export function EditInvoice(props: { invoice: AdInvoice; sources: Opt[]; entities: Opt[]; today: string }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<FormState | null>(null);
  const [busy, start] = useTransition();
  if (open) {
    return (
      <div className="mt-3 rounded-2xl bg-panel p-4">
        <InvoiceForm {...props} onDone={() => setOpen(false)} />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="text-xs text-accent-strong underline" onClick={() => setOpen(true)}>змінити</button>
      <button
        type="button"
        disabled={busy}
        className="text-xs text-danger underline disabled:opacity-50"
        onClick={() => window.confirm('Видалити цей рахунок?') && start(async () => setMsg(await deleteInvoice(props.invoice.id)))}
      >
        видалити
      </button>
      {msg?.error && <span className="text-xs text-danger">{msg.error}</span>}
    </div>
  );
}

export type InvoiceOption = {
  id: string;
  label: string;
  kind: 'package' | 'subscription';
  unit: number | null;
  from: string;
  to: string | null;
  remaining: number | null;
};

export function PublicationForm({ vacancies, invoices, today, vacancyId }: { vacancies: Opt[]; invoices: InvoiceOption[]; today: string; vacancyId?: string }) {
  const [state, action] = useActionState<FormState, FormData>(addPublication, {});
  const [day, setDay] = useState(today);
  const [inv, setInv] = useState('');
  const [qty, setQty] = useState('1');
  const usable = invoices.filter((i) => day >= i.from && (!i.to || day <= i.to) && (i.remaining == null || i.remaining > 0));
  const chosen = usable.find((i) => i.id === inv);
  useEffect(() => {
    if (state.ok) setQty('1');
  }, [state]);
  if (invoices.length === 0) {
    return <p className="text-sm text-ink-soft">Немає рахунків, з яких можна публікувати. Спершу внесіть рахунок у вкладці «Рахунки» (це робить адміністратор).</p>;
  }
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-[minmax(0,1.3fr)_10rem_minmax(0,1.5fr)_6rem]">
        {vacancyId ? (
          <input type="hidden" name="vacancy_id" value={vacancyId} />
        ) : (
          <Field label="Вакансія" htmlFor="pub-vac">
            <Select id="pub-vac" name="vacancy_id" defaultValue="" required>
              <option value="">— оберіть —</option>
              {vacancies.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Дата публікації" htmlFor="pub-day">
          <Input id="pub-day" type="date" name="published_on" value={day} onChange={(e) => setDay(e.target.value)} required />
        </Field>
        <Field label="З якого рахунку" htmlFor="pub-inv" hint={chosen?.unit ? `Вартість: ${money(chosen.unit * (Number(qty) || 1))}` : chosen ? 'Ціна порахується, коли буде перша публікація за підпискою' : undefined}>
          <Select id="pub-inv" name="invoice_id" value={chosen ? inv : ''} onChange={(e) => setInv(e.target.value)} required>
            <option value="">{usable.length ? '— оберіть —' : 'на цю дату немає діючих рахунків'}</option>
            {usable.map((i) => (
              <option key={i.id} value={i.id}>{i.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Кількість" htmlFor="pub-qty">
          <Input id="pub-qty" name="quantity" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} required />
        </Field>
      </div>
      <Input name="note" maxLength={500} placeholder="Примітка (необов’язково): напр. «повторна публікація», «підняття»" aria-label="Примітка" />
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <p className="text-sm text-ok">{state.ok}</p>}
      <SubmitButton pendingText="Записую…">Записати публікацію</SubmitButton>
    </form>
  );
}

export function DeletePublication({ id }: { id: string }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        title="Видалити публікацію"
        aria-label="Видалити публікацію"
        className="rounded-lg p-1 text-ink-soft hover:bg-danger-soft hover:text-danger disabled:opacity-50"
        onClick={() => window.confirm('Видалити цю публікацію? Вона повернеться в пакет.') && start(async () => setErr((await deletePublication(id)).error ?? ''))}
      >
        <Trash2 className="h-4 w-4" />
      </button>
      {err && <span className="text-xs text-danger">{err}</span>}
    </span>
  );
}
