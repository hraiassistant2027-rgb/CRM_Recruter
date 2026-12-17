'use client';
import { useActionState, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { ChevronDown, Printer, Trash2 } from 'lucide-react';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { money } from '@/lib/ad-costs';
import { PERIOD_LABELS, STATUS_LABELS, type BudgetExpense, type BudgetRecurring, type BudgetStatus } from '@/lib/budget';
import type { FormState } from '@/lib/form-state';
import {
  decideExpense,
  deleteEstimateItem,
  deleteExpense,
  deleteFunding,
  deleteRecurring,
  payRecurring,
  removeExpenseFile,
  saveEstimateItem,
  saveExpense,
  saveFunding,
  saveRecurring,
} from './actions';

type Opt = { id: string; name: string };
export type ExpenseOptions = {
  categories: Opt[];
  entities: Opt[];
  vacancies: Opt[];
  projects: Opt[];
  estimate: (Opt & { project_id: string })[];
};

function Msg({ state }: { state: FormState }) {
  if (state.error) return <Alert>{state.error}</Alert>;
  if (state.ok) return <p className="text-sm text-ok" role="status">{state.ok}</p>;
  return null;
}

const numeric = (s: string) => s.replace(',', '.').replace(/[^\d.]/g, '');

// ---------------------------------------------------------------------
// Витрата: додати / змінити
// ---------------------------------------------------------------------
export function ExpenseForm({
  expense,
  options,
  today,
  canApprove,
  preset,
  onDone,
}: {
  expense?: BudgetExpense;
  options: ExpenseOptions;
  today: string;
  canApprove: boolean;
  preset?: { project_id?: string; vacancy_id?: string };
  onDone?: () => void;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveExpense, {});
  const [project, setProject] = useState(expense?.project_id ?? preset?.project_id ?? '');
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) {
      if (!expense) formRef.current?.reset();
      onDone?.();
    }
  }, [state, expense, onDone]);
  const p = expense?.id ?? 'new';
  const statuses: BudgetStatus[] = canApprove || expense?.status === 'approved' || expense?.status === 'rejected'
    ? ['planned', 'pending', 'approved', 'paid', 'rejected']
    : ['planned', 'pending', 'paid'];
  const items = options.estimate.filter((i) => i.project_id === project);
  return (
    <form ref={formRef} action={action} className="space-y-4">
      {expense && <input type="hidden" name="id" value={expense.id} />}
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="За що" htmlFor={`t-${p}`}>
          <Input id={`t-${p}`} name="title" defaultValue={expense?.title ?? ''} required maxLength={300} placeholder="напр. «Друк буклетів на ярмарок»" />
        </Field>
        <Field label="Стаття бюджету" htmlFor={`c-${p}`} hint="Рекламу вакансій вносьте у «Витрати на пошук»">
          <Select id={`c-${p}`} name="category_id" defaultValue={expense?.category_id ?? ''} required>
            <option value="">— оберіть —</option>
            {options.categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Сума, грн" htmlFor={`a-${p}`}>
          <Input id={`a-${p}`} name="amount" inputMode="decimal" defaultValue={expense ? String(expense.amount) : ''} required placeholder="12000" />
        </Field>
        <Field label="Дата оплати" htmlFor={`d-${p}`} hint="Для запланованої — коли треба оплатити">
          <Input id={`d-${p}`} type="date" name="expense_date" defaultValue={expense?.expense_date ?? today} required />
        </Field>
        <Field label="Статус" htmlFor={`s-${p}`} hint={canApprove ? undefined : 'Погоджує керівник з правом погодження'}>
          <Select id={`s-${p}`} name="status" defaultValue={expense?.status ?? 'planned'}>
            {statuses.map((s) => (
              <option key={s} value={s} disabled={!canApprove && (s === 'approved' || s === 'rejected') && s !== expense?.status}>{STATUS_LABELS[s]}</option>
            ))}
          </Select>
        </Field>
        <Field label="Кому платимо" htmlFor={`v-${p}`}>
          <Input id={`v-${p}`} name="vendor" defaultValue={expense?.vendor ?? ''} maxLength={200} placeholder="постачальник, сервіс, агенція" />
        </Field>
        <Field label="Вакансія (якщо витрата на неї)" htmlFor={`vac-${p}`} hint="Увійде в ціну найму вакансії">
          <Select id={`vac-${p}`} name="vacancy_id" defaultValue={expense?.vacancy_id ?? preset?.vacancy_id ?? ''}>
            <option value="">— не прив’язано —</option>
            {options.vacancies.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Захід (проєкт участі)" htmlFor={`pr-${p}`}>
          <Select id={`pr-${p}`} name="project_id" value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">— не прив’язано —</option>
            {options.projects.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Стаття кошторису заходу" htmlFor={`ei-${p}`} hint={project && !items.length ? 'У кошторисі заходу ще немає статей' : undefined}>
          <Select id={`ei-${p}`} name="estimate_item_id" defaultValue={expense?.estimate_item_id ?? ''} disabled={!project || !items.length} key={project}>
            <option value="">— без статті —</option>
            {items.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Платник (юрособа)" htmlFor={`le-${p}`}>
          <Select id={`le-${p}`} name="legal_entity_id" defaultValue={expense?.legal_entity_id ?? ''}>
            <option value="">— не вказано —</option>
            {options.entities.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Номер рахунку / чека" htmlFor={`n-${p}`}>
          <Input id={`n-${p}`} name="number" defaultValue={expense?.number ?? ''} maxLength={100} />
        </Field>
        <Field label={expense?.file_name ? `Замінити документ (зараз: ${expense.file_name})` : 'Чек, рахунок або акт'} htmlFor={`f-${p}`} hint="PDF, фото, Word, Excel — до 20 МБ">
          <Input id={`f-${p}`} type="file" name="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip" />
        </Field>
      </div>
      <Input name="comment" defaultValue={expense?.comment ?? ''} maxLength={1000} placeholder="Коментар (необов’язково)" aria-label="Коментар" />
      <Msg state={state} />
      <div className="flex gap-2">
        <SubmitButton pendingText="Зберігаю…">{expense ? 'Зберегти витрату' : 'Додати витрату'}</SubmitButton>
        {onDone && expense && (
          <Button type="button" variant="ghost" onClick={onDone}>Скасувати</Button>
        )}
      </div>
    </form>
  );
}

// Розгортання форми «Додати …» (щоб не займала місце)
export function AddPanel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group rounded-3xl bg-white p-5 shadow-card print:hidden">
      <summary className="inline-flex cursor-pointer select-none items-center gap-2 text-base font-semibold text-ink">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-accent text-on-accent">+</span> {label}
        <ChevronDown className="h-4 w-4 transition group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}

// Рядок реєстру, який розгортається в панель дій
export function ExpandRow({ cells, panel, cols }: { cells: ReactNode; panel: ReactNode; cols: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr className={`border-t border-line ${open ? 'bg-panel' : 'hover:bg-panel/60'}`}>
        {cells}
        <td className="px-3 py-2.5 text-right print:hidden">
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-accent-strong hover:bg-accent-soft">
            {open ? 'Згорнути' : 'Відкрити'} <ChevronDown className={`h-3.5 w-3.5 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
          </button>
        </td>
      </tr>
      {open && (
        <tr className="bg-panel">
          <td colSpan={cols} className="px-3 pb-4">{panel}</td>
        </tr>
      )}
    </>
  );
}

// Панель витрати: погодження, «оплачено», зміна, видалення
export function ExpensePanel({ expense, options, today, canApprove }: { expense: BudgetExpense; options: ExpenseOptions; today: string; canApprove: boolean }) {
  const [edit, setEdit] = useState(false);
  const [state, action] = useActionState<FormState, FormData>(decideExpense, {});
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<FormState>({});
  const decision = useRef<HTMLInputElement>(null);
  const setDecision = (v: string) => {
    if (decision.current) decision.current.value = v;
  };
  if (edit) return <ExpenseForm expense={expense} options={options} today={today} canApprove={canApprove} onDone={() => setEdit(false)} />;
  const s = expense.status;
  return (
    <div className="space-y-3 pt-2">
      {(s === 'pending' || s === 'planned' || s === 'approved' || s === 'rejected') && (
        <form action={action} className="space-y-2">
          <input type="hidden" name="id" value={expense.id} />
          <input type="hidden" name="status" ref={decision} defaultValue="" />
          <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_11rem]">
            <Input name="approval_note" defaultValue={expense.approval_note ?? ''} maxLength={1000} aria-label="Коментар керівника" placeholder={s === 'pending' ? 'Коментар керівника: чому погоджено чи відхилено' : 'Коментар керівника'} />
            {s !== 'rejected' && <Input type="date" name="expense_date" defaultValue={expense.expense_date < today ? expense.expense_date : today} aria-label="Дата оплати" title="Дата оплати (для «Оплачено»)" />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canApprove && s === 'pending' && (
              <>
                <SubmitButton onClick={() => setDecision('approved')} pendingText="…">Погодити</SubmitButton>
                <SubmitButton onClick={() => setDecision('rejected')} variant="danger" pendingText="…">Відхилити</SubmitButton>
              </>
            )}
            {s === 'planned' && <SubmitButton onClick={() => setDecision('pending')} variant="secondary" pendingText="…">Надіслати на погодження</SubmitButton>}
            {s !== 'rejected' && <SubmitButton onClick={() => setDecision('paid')} variant="secondary" pendingText="…">Оплачено</SubmitButton>}
            {(s === 'approved' || s === 'rejected') && <SubmitButton onClick={() => setDecision('pending')} variant="ghost" pendingText="…">Повернути на погодження</SubmitButton>}
          </div>
        </form>
      )}
      <Msg state={state} />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Button type="button" variant="secondary" onClick={() => setEdit(true)}>Змінити</Button>
        {expense.file_name && (
          <>
            <a href={`/api/budget-file/${expense.id}`} className="text-accent-strong underline">Завантажити документ</a>
            <button type="button" disabled={busy} className="text-xs text-ink-soft underline" onClick={() => window.confirm('Прибрати документ з витрати?') && start(async () => setMsg(await removeExpenseFile(expense.id)))}>
              прибрати документ
            </button>
          </>
        )}
        <button
          type="button"
          disabled={busy}
          className="text-xs text-danger underline disabled:opacity-50"
          onClick={() => window.confirm(`Видалити витрату «${expense.title}»?`) && start(async () => setMsg(await deleteExpense(expense.id)))}
        >
          видалити витрату
        </button>
      </div>
      <Msg state={msg} />
    </div>
  );
}

// ---------------------------------------------------------------------
// Регулярні платежі
// ---------------------------------------------------------------------
export function RecurringForm({ item, categories, entities, today, onDone }: { item?: BudgetRecurring; categories: Opt[]; entities: Opt[]; today: string; onDone?: () => void }) {
  const [state, action] = useActionState<FormState, FormData>(saveRecurring, {});
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) {
      if (!item) formRef.current?.reset();
      onDone?.();
    }
  }, [state, item, onDone]);
  const p = item?.id ?? 'new';
  return (
    <form ref={formRef} action={action} className="space-y-4">
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Сервіс" htmlFor={`rn-${p}`}>
          <Input id={`rn-${p}`} name="name" defaultValue={item?.name ?? ''} required maxLength={200} placeholder="Work.ua — доступ до бази резюме" />
        </Field>
        <Field label="Стаття бюджету" htmlFor={`rc-${p}`}>
          <Select id={`rc-${p}`} name="category_id" defaultValue={item?.category_id ?? ''} required>
            <option value="">— оберіть —</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Сума за раз, грн" htmlFor={`ra-${p}`}>
          <Input id={`ra-${p}`} name="amount" inputMode="decimal" defaultValue={item ? String(item.amount) : ''} required placeholder="900" />
        </Field>
        <Field label="Як часто" htmlFor={`rp-${p}`}>
          <Select id={`rp-${p}`} name="period" defaultValue={item?.period ?? 'month'}>
            {Object.entries(PERIOD_LABELS).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </Select>
        </Field>
        <Field label="Наступна оплата" htmlFor={`rd-${p}`}>
          <Input id={`rd-${p}`} type="date" name="next_date" defaultValue={item?.next_date ?? today} required />
        </Field>
        <Field label="Нагадати за, днів" htmlFor={`rr-${p}`} hint="Нагадування з’явиться в «Моїх задачах» о 9:00">
          <Input id={`rr-${p}`} name="remind_days" inputMode="numeric" defaultValue={String(item?.remind_days ?? 3)} required />
        </Field>
        <Field label="Кому платимо" htmlFor={`rv-${p}`}>
          <Input id={`rv-${p}`} name="vendor" defaultValue={item?.vendor ?? ''} maxLength={200} placeholder="ТОВ «…»" />
        </Field>
        <Field label="Платник (юрособа)" htmlFor={`rl-${p}`}>
          <Select id={`rl-${p}`} name="legal_entity_id" defaultValue={item?.legal_entity_id ?? ''}>
            <option value="">— не вказано —</option>
            {entities.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Коментар" htmlFor={`rm-${p}`}>
          <Input id={`rm-${p}`} name="comment" defaultValue={item?.comment ?? ''} maxLength={1000} placeholder="тариф, логін власника, умови" />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="is_active" defaultChecked={item?.is_active ?? true} className="accent-[var(--color-accent-strong)]" /> активний (нагадувати і рахувати в прогнозі)
      </label>
      <Msg state={state} />
      <div className="flex gap-2">
        <SubmitButton pendingText="Зберігаю…">{item ? 'Зберегти' : 'Додати платіж'}</SubmitButton>
        {onDone && item && (
          <Button type="button" variant="ghost" onClick={onDone}>Скасувати</Button>
        )}
      </div>
    </form>
  );
}

export function RecurringActions({ item, categories, entities, today }: { item: BudgetRecurring; categories: Opt[]; entities: Opt[]; today: string }) {
  const [mode, setMode] = useState<'' | 'pay' | 'edit'>('');
  const [state, action] = useActionState<FormState, FormData>(payRecurring, {});
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<FormState>({});
  useEffect(() => {
    if (state.ok) setMode('');
  }, [state]);
  if (mode === 'edit') return <div className="mt-3 rounded-2xl bg-panel p-4"><RecurringForm item={item} categories={categories} entities={entities} today={today} onDone={() => setMode('')} /></div>;
  return (
    <div className="mt-3 space-y-2">
      {mode === 'pay' ? (
        <form action={action} className="flex flex-wrap items-end gap-2 rounded-2xl bg-panel p-3">
          <input type="hidden" name="id" value={item.id} />
          <Field label="Дата оплати" htmlFor={`pd-${item.id}`}>
            <Input id={`pd-${item.id}`} type="date" name="paid_on" defaultValue={today} required className="w-40" />
          </Field>
          <Field label="Сума, грн" htmlFor={`pa-${item.id}`}>
            <Input id={`pa-${item.id}`} name="amount" inputMode="decimal" defaultValue={String(item.amount)} required className="w-32" onChange={(e) => (e.target.value = numeric(e.target.value))} />
          </Field>
          <SubmitButton pendingText="…">Записати оплату</SubmitButton>
          <Button type="button" variant="ghost" onClick={() => setMode('')}>Скасувати</Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {item.is_active && <Button type="button" onClick={() => setMode('pay')}>Оплачено</Button>}
          <Button type="button" variant="secondary" onClick={() => setMode('edit')}>Змінити</Button>
          <button type="button" disabled={busy} className="text-xs text-danger underline" onClick={() => window.confirm(`Видалити регулярний платіж «${item.name}»? Уже записані оплати залишаться в реєстрі.`) && start(async () => setMsg(await deleteRecurring(item.id)))}>
            видалити
          </button>
        </div>
      )}
      <Msg state={state} />
      <Msg state={msg} />
    </div>
  );
}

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

export function PrintButton() {
  return (
    <Button type="button" variant="secondary" onClick={() => window.print()} className="print:hidden">
      <Printer className="h-4 w-4" aria-hidden /> Друк / PDF
    </Button>
  );
}
