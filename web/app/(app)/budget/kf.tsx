'use client';
// Інтерактив сторінок бюджету у вигляді макета «KAN Finance»: діалоги, форми, фільтри реєстру
import Link from '@/components/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useActionState,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react';
import { useFormStatus } from 'react-dom';
import {
  compStatus,
  COMP_SOURCE_LABELS,
  debtOf,
  parseAmount,
  shortDate,
  PERIOD_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
  uah,
  type BudgetExpense,
  type BudgetRecurring,
  type BudgetStatus,
} from '@/lib/budget';
import type { FormState } from '@/lib/form-state';
import {
  archiveReport,
  createEvent,
  decideExpense,
  deleteExpense,
  deleteFunding,
  deleteRecurring,
  deleteReport,
  payRecurring,
  removeExpenseFile,
  saveEstimateItem,
  deleteEstimateItem,
  saveEventLabel,
  saveExpense,
  saveFunding,
  saveRecurring,
} from './actions';
import { REPORT_SECTIONS } from './reports/shared';

type Opt = { id: string; name: string };
export type KfOptions = {
  categories: Opt[];
  entities: Opt[];
  vacancies: Opt[];
  projects: Opt[];
  estimate: (Opt & { project_id: string })[];
  people?: string[];
};

// ---------------------------------------------------------------------
// Рамка: меню розділу
// ---------------------------------------------------------------------
const NAV: [string, string, string][] = [
  ['/budget', '▦', 'Огляд фінансів'],
  ['/budget/expenses', '☷', 'Реєстр витрат'],
  ['/budget/recurring', '↻', 'Регулярні платежі'],
  ['/budget/events', '▣', 'Івенти та проєкти'],
  ['/budget/documents', '▤', 'Чеки та документи'],
  ['/budget/calendar', '▦', 'Календар оплат'],
  ['/budget/reports', '▥', 'Фінансові звіти'],
  ['/budget/settings', '⚙', 'Налаштування'],
];

export function KfNav() {
  const path = usePathname();
  const active = (href: string) => (href === '/budget' ? path === href : path === href || path.startsWith(`${href}/`)) || (href === '/budget/settings' && path === '/budget/plan');
  const nav = useRef<HTMLElement>(null);
  // На вузькому екрані меню гортається вбік — показуємо активну вкладку
  useEffect(() => {
    const a = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const n = nav.current;
    if (a && n && n.scrollWidth > n.clientWidth) n.scrollLeft = a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2;
  }, [path]);
  return (
    <nav ref={nav} className="kf-tabs rounded-2xl bg-white shadow-card" aria-label="Розділи бюджету">
      {NAV.map(([href, , label]) => (
        <Link key={href} href={href} className={active(href) ? 'bg-accent text-on-accent' : ''} aria-current={active(href) ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

// ---------------------------------------------------------------------
// Діалог (як <dialog id="modal"> макета). Вміст створюється лише при відкритті.
// ---------------------------------------------------------------------
// Класи кнопки: основна кнопка бере акцент теми CRM (bg-accent — його підхоплюють і теми «Неоморфізм» / «Графіт»)
export const btn = (cls: string) => `kf-btn ${cls}${/\bprimary\b/.test(cls) ? ' bg-accent text-on-accent' : ''}`;

const DlgCtx = createContext<{ close: () => void }>({ close: () => {} });
export const useDlg = () => useContext(DlgCtx);

export function Modal({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const close = () => ref.current?.close();
  return (
    <dialog ref={ref} className="kf-dialog bg-white" onClose={onClose} onClick={(e) => e.target === ref.current && close()}>
      <div className="spread">
        <h2>{title}</h2>
        <button type="button" className="kf-btn secondary" onClick={close} aria-label="Закрити">✕</button>
      </div>
      <DlgCtx.Provider value={{ close }}>{children}</DlgCtx.Provider>
    </dialog>
  );
}

export function Dlg({ label, title, cls = 'secondary', children, hint, initialOpen = false }: { label: ReactNode; title: ReactNode; cls?: string; children: ReactNode; hint?: string; initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <>
      <button type="button" className={btn(cls)} onClick={() => setOpen(true)} title={hint}>{label}</button>
      {open && <Modal title={title} onClose={() => setOpen(false)}>{children}</Modal>}
    </>
  );
}

export function Submit({ children, cls = 'primary', onClick }: { children: ReactNode; cls?: string; onClick?: () => void }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={btn(cls)} disabled={pending} onClick={onClick}>
      {pending ? 'Зачекайте…' : children}
    </button>
  );
}

export function Msg({ state }: { state: FormState }) {
  if (state.error) return <p className="err-note" role="alert">{state.error}</p>;
  if (state.ok) return <p className="ok-note" role="status">{state.ok}</p>;
  return null;
}

// Закрити діалог після успішного збереження
export function useCloseOnOk(state: FormState, keepOpen = false) {
  const { close } = useDlg();
  useEffect(() => {
    if (state.ok && !keepOpen) {
      const t = setTimeout(close, 700);
      return () => clearTimeout(t);
    }
  }, [state, close, keepOpen]);
}

// «Бюджетний режим»: показати плитки бюджету (план на рік) на огляді. Запам'ятовується в браузері.
export function BudgetModeToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const v = localStorage.getItem('kf-budget') === '1';
    setOn(v);
    document.documentElement.dataset.kfBudget = v ? '1' : '';
  }, []);
  return (
    <label className="chk" style={{ margin: 0 }}>
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setOn(e.target.checked);
          localStorage.setItem('kf-budget', e.target.checked ? '1' : '0');
          document.documentElement.dataset.kfBudget = e.target.checked ? '1' : '';
        }}
      />
      Бюджетний режим
    </label>
  );
}

// ---------------------------------------------------------------------
// Витрата: форма (нова / редагування)
// ---------------------------------------------------------------------
export function ExpenseForm({ expense, options, today, canApprove, preset }: { expense?: BudgetExpense; options: KfOptions; today: string; canApprove: boolean; preset?: { project_id?: string; vacancy_id?: string; estimate_item_id?: string } }) {
  const [state, action] = useActionState<FormState, FormData>(saveExpense, {});
  useCloseOnOk(state);
  const [project, setProject] = useState(expense?.project_id ?? preset?.project_id ?? '');
  const [source, setSource] = useState<string>(expense?.funding_source ?? 'direct');
  const items = options.estimate.filter((i) => i.project_id === project);
  const decided: BudgetStatus[] = ['approved', 'rework', 'rejected'];
  const statuses: BudgetStatus[] = ['planned', 'pending', 'approved', 'rework', 'paid', 'rejected'].filter(
    (s) => canApprove || !decided.includes(s as BudgetStatus) || s === expense?.status,
  ) as BudgetStatus[];
  return (
    <form action={action}>
      {expense && <input type="hidden" name="id" value={expense.id} />}
      <label className="f">
        Назва
        <input name="title" required maxLength={300} defaultValue={expense?.title ?? ''} placeholder="напр. «Друк буклетів на ярмарок»" />
      </label>
      <div className="form-grid">
        <label className="f">
          Дата
          <input name="expense_date" type="date" required defaultValue={expense?.expense_date ?? today} />
        </label>
        <label className="f">
          Сума, грн
          <input name="amount" inputMode="decimal" required defaultValue={expense ? String(expense.amount) : ''} placeholder="0" />
        </label>
        <label className="f">
          Категорія
          <select name="category_id" required defaultValue={expense?.category_id ?? ''}>
            <option value="">— оберіть —</option>
            {options.categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Статус
          <select name="status" defaultValue={expense?.status ?? 'planned'}>
            {statuses.map((s) => (
              <option key={s} value={s}>{STATUS_LABELS[s]}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Джерело
          <select name="funding_source" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="direct">Пряма оплата</option>
            <option value="received">Отримані кошти</option>
            <option value="personal">Особисті кошти співробітника</option>
          </select>
        </label>
        {source === 'personal' && (
          <label className="f">
            Хто оплатив (ПІБ співробітника)
            <input name="paid_by" maxLength={200} list="kf-people" defaultValue={expense?.paid_by ?? ''} placeholder="кому потрібно компенсувати" autoComplete="off" />
            <datalist id="kf-people">
              {(options.people ?? []).map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </label>
        )}
        <label className="f">
          Кому платимо
          <input name="vendor" maxLength={200} defaultValue={expense?.vendor ?? ''} placeholder="постачальник, сервіс" />
        </label>
        <label className="f">
          Івент / проєкт
          <select name="project_id" value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">— не прив’язано —</option>
            {options.projects.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Стаття кошторису
          <select name="estimate_item_id" key={project} defaultValue={expense?.estimate_item_id ?? preset?.estimate_item_id ?? ''} disabled={!items.length}>
            <option value="">— без статті —</option>
            {items.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Вакансія
          <select name="vacancy_id" defaultValue={expense?.vacancy_id ?? preset?.vacancy_id ?? ''}>
            <option value="">— не прив’язано —</option>
            {options.vacancies.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Платник (юрособа)
          <select name="legal_entity_id" defaultValue={expense?.legal_entity_id ?? ''}>
            <option value="">— не вказано —</option>
            {options.entities.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Номер рахунку / чека
          <input name="number" maxLength={100} defaultValue={expense?.number ?? ''} />
        </label>
        <label className="f">
          {expense?.file_name ? 'Замінити документ' : 'Чек / рахунок / акт'}
          <input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip" />
        </label>
      </div>
      <label className="f">
        Коментар
        <input name="comment" maxLength={1000} defaultValue={expense?.comment ?? ''} />
      </label>
      <p className="notice">Рекламу вакансій (robota.ua, Work.ua, OLX) вносьте у «Витрати на пошук» — вона з’явиться тут сама.</p>
      <Msg state={state} />
      <p><Submit>{expense ? 'Зберегти зміни' : 'Додати витрату'}</Submit></p>
    </form>
  );
}

// ---------------------------------------------------------------------
// Витрата: картка «Відкрити» (деталі, погодження, редагування, історія) — один діалог на сторінку
// ---------------------------------------------------------------------
type Hub = {
  expenses: BudgetExpense[];
  options: KfOptions;
  names: Record<string, string>;
  canApprove: boolean;
  today: string;
  open: (id: string) => void;
};
const HubCtx = createContext<Hub | null>(null);
export const useHub = () => useContext(HubCtx);

export function ExpenseHub({ expenses, options, names, canApprove, today, initial, children }: Omit<Hub, 'open'> & { initial?: string; children: ReactNode }) {
  const [id, setId] = useState<string | null>(initial && expenses.some((e) => e.id === initial) ? initial : null);
  const value = useMemo(() => ({ expenses, options, names, canApprove, today, open: setId }), [expenses, options, names, canApprove, today]);
  const exp = id ? expenses.find((e) => e.id === id) : undefined;
  return (
    <HubCtx.Provider value={value}>
      {children}
      {exp && (
        <Modal key={exp.id} title={exp.title} onClose={() => setId(null)}>
          <ExpenseCard expense={exp} hub={value} />
        </Modal>
      )}
    </HubCtx.Provider>
  );
}

export function OpenExpense({ id, label = 'Відкрити', small }: { id: string; label?: string; small?: boolean }) {
  const hub = useContext(HubCtx);
  const cls = `kf-btn secondary${small ? ' small' : ''}`;
  if (!hub) return <Link className={cls} href={`/budget/expenses?open=${id}`}>{label}</Link>;
  return (
    <button type="button" className={cls} onClick={() => hub.open(id)}>{label}</button>
  );
}

// «+ Витрата» на будь-якій сторінці з ExpenseHub
export function AddExpense({ preset, label = '+ Витрата', cls = 'primary' }: { preset?: { project_id?: string; vacancy_id?: string; estimate_item_id?: string }; label?: string; cls?: string }) {
  const hub = useContext(HubCtx);
  if (!hub) return null;
  return (
    <Dlg label={label} title="Нова витрата" cls={cls}>
      <ExpenseForm options={hub.options} today={hub.today} canApprove={hub.canApprove} preset={preset} />
    </Dlg>
  );
}

function ExpenseCard({ expense: e, hub }: { expense: BudgetExpense; hub: Hub }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'approve' | 'history'>('view');
  const [state, action] = useActionState<FormState, FormData>(decideExpense, {});
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<FormState>({});
  const decision = useRef<HTMLInputElement>(null);
  const set = (v: string) => {
    if (decision.current) decision.current.value = v;
  };
  const n = (id: string | null) => (id ? hub.names[id] ?? '' : '');
  const where = [n(e.category_id), SOURCE_LABELS[e.funding_source], n(e.project_id), n(e.vacancy_id), e.vendor].filter(Boolean).join(' · ');

  if (e.fromAds) {
    return (
      <>
        <div className="grid">
          <div className="card rounded-3xl bg-white shadow-card"><small>Сума</small><div className="metric">{uah(e.amount)}</div></div>
          <div className="card rounded-3xl bg-white shadow-card"><small>Статус</small><div className="metric">Оплачено</div></div>
        </div>
        <p>Дата: {e.expense_date} · {where}</p>
        <p className="notice">Рахунок за рекламу вакансій з розділу «Витрати на пошук». Змінюється там.</p>
        <p><Link className="kf-btn secondary" href="/ad-costs">Відкрити «Витрати на пошук»</Link></p>
      </>
    );
  }

  if (mode === 'edit') {
    return (
      <>
        <p><button type="button" className="kf-btn secondary small" onClick={() => setMode('view')}>← Назад</button></p>
        <ExpenseForm expense={e} options={hub.options} today={hub.today} canApprove={hub.canApprove} />
      </>
    );
  }

  if (mode === 'history') {
    const rows: [string, string][] = [];
    if (e.created_at) rows.push([e.created_at.slice(0, 10), `Створено${e.created_by ? ` · ${n(e.created_by)}` : ''}`]);
    if (e.approved_at) rows.push([e.approved_at.slice(0, 10), `${STATUS_LABELS[e.status === 'paid' ? 'approved' : e.status]}${e.approved_by ? ` · ${n(e.approved_by)}` : ''}${e.approval_note ? ` · «${e.approval_note}»` : ''}`]);
    if (e.status === 'paid') rows.push([e.expense_date, 'Оплачено']);
    if (e.file_name) rows.push(['', `Документ: ${e.file_name}`]);
    return (
      <>
        <p><button type="button" className="kf-btn secondary small" onClick={() => setMode('view')}>← Назад</button></p>
        {rows.map(([d, t], i) => (
          <div key={i} className="card rounded-3xl bg-white shadow-card" style={{ marginBottom: 8 }}>◷ {d ? `${d} · ` : ''}{t}</div>
        ))}
      </>
    );
  }

  if (mode === 'approve') {
    return (
      <form action={action}>
        <input type="hidden" name="id" value={e.id} />
        <p><button type="button" className="kf-btn secondary small" onClick={() => setMode('view')}>← Назад</button></p>
        <label className="f">
          Статус
          <select name="status" defaultValue={e.status === 'planned' || e.status === 'paid' ? 'pending' : e.status}>
            <option value="pending">Очікує погодження</option>
            <option value="approved" disabled={!hub.canApprove}>Погоджено</option>
            <option value="rework" disabled={!hub.canApprove}>Потребує доопрацювання</option>
            <option value="rejected" disabled={!hub.canApprove}>Відхилено</option>
          </select>
        </label>
        <label className="f">
          Погоджена сума
          <input name="approved_amount" inputMode="decimal" defaultValue={String(e.approved_amount ?? e.amount)} disabled={!hub.canApprove} />
        </label>
        <label className="f">
          Керівник
          <input value={hub.canApprove ? 'Ви (запишеться автоматично)' : 'Погоджує керівник з правом погодження'} readOnly />
        </label>
        <label className="f">
          Коментар керівника
          <input name="approval_note" maxLength={1000} defaultValue={e.approval_note ?? ''} placeholder="Обов’язково, якщо відхилено або на доопрацювання" />
        </label>
        <Msg state={state} />
        <p><Submit>Зберегти рішення</Submit></p>
      </form>
    );
  }

  const decisionTag =
    e.status === 'pending' || e.status === 'rework' || e.status === 'approved' || e.status === 'rejected' ? (
      <span className={`tag ${e.status === 'approved' ? 'green' : e.status === 'rejected' ? 'red' : 'amber'}`}>{STATUS_LABELS[e.status]}</span>
    ) : (
      <span className="tag">{e.approved_at ? 'Погоджено' : 'Не застосовується'}</span>
    );
  return (
    <>
      <div className="grid">
        <div className="card rounded-3xl bg-white shadow-card"><small>Сума</small><div className="metric">{uah(e.amount)}</div>{e.approved_amount != null && e.approved_amount !== e.amount && <small>погоджено {uah(e.approved_amount)}</small>}</div>
        <div className="card rounded-3xl bg-white shadow-card"><small>Статус</small><div className="metric" style={{ fontSize: 20 }}>{STATUS_LABELS[e.status]}</div></div>
      </div>
      <p>Дата: {e.expense_date} · {where}{e.number ? ` · № ${e.number}` : ''}</p>
      {e.comment && <p className="muted">{e.comment}</p>}
      {e.funding_source === 'personal' && (
        <div className="info-box" style={{ marginBottom: 12 }}>
          <b>Особисті кошти співробітника</b> · {e.status === 'paid' ? compStatus(e) : 'компенсація — після оплати'}
          <br />Хто оплатив: {e.paid_by || <span className="muted">не вказано</span>} · Сума: {uah(e.amount)} · Компенсовано: {uah(e.compensated ?? 0)} · <b>Борг: {uah(debtOf(e))}</b>
          {(e.compensations ?? []).length > 0 && (
            <>
              <br /><b>Історія компенсацій</b>
              {(e.compensations ?? []).map((c) => (
                <span key={c.id} style={{ display: 'block' }}>
                  ◷ {shortDate(c.date)} · {uah(c.amount)} · кому: {c.recipient || '—'}{c.comp_source ? ` · ${COMP_SOURCE_LABELS[c.comp_source]}` : ''}{c.source ? ` · від: ${c.source}` : ''}{c.comment ? ` · ${c.comment}` : ''}
                </span>
              ))}
            </>
          )}
          {debtOf(e) > 0 && (
            <p className="row" style={{ margin: '8px 0 0' }}>
              <Link className={btn('primary small')} href={`/budget?compensate=${e.id}`}>Компенсувати</Link>
            </p>
          )}
        </div>
      )}
      <div className="card rounded-3xl bg-white shadow-card">
        <h3>Погодження</h3>
        {decisionTag}
        <p>{e.approval_note ? `Коментар керівника: ${e.approval_note}` : 'Підтвердження та коментар керівника'}{e.approved_by ? ` · ${n(e.approved_by)}` : ''}</p>
        <button type="button" className="kf-btn secondary" onClick={() => setMode('approve')}>Форма погодження</button>
      </div>
      <form action={action} className="row" style={{ marginTop: 14 }}>
        <input type="hidden" name="id" value={e.id} />
        <input type="hidden" name="status" ref={decision} defaultValue="" />
        <input type="hidden" name="expense_date" value={e.expense_date < hub.today ? e.expense_date : hub.today} />
        {(e.status === 'planned' || e.status === 'rework') && <Submit cls="secondary" onClick={() => set('pending')}>Надіслати на погодження</Submit>}
        {e.status !== 'paid' && e.status !== 'rejected' && <Submit cls="secondary" onClick={() => set('paid')}>Оплачено</Submit>}
      </form>
      <Msg state={state} />
      <p className="row">
        <button type="button" className="kf-btn secondary" onClick={() => setMode('edit')}>Редагувати</button>
        {e.file_name ? (
          <a className="kf-btn secondary" href={`/api/budget-file/${e.id}`}>Документи</a>
        ) : (
          <Link className="kf-btn secondary" href="/budget/documents">Документи</Link>
        )}
        <button type="button" className="kf-btn secondary" onClick={() => setMode('history')}>Історія</button>
        {e.file_name && (
          <button type="button" disabled={busy} className="kf-btn secondary small" onClick={() => window.confirm('Прибрати документ з витрати?') && start(async () => setMsg(await removeExpenseFile(e.id)))}>
            Прибрати документ
          </button>
        )}
        <button type="button" disabled={busy} className="kf-btn danger small" onClick={() => window.confirm(`Видалити витрату «${e.title}»?`) && start(async () => setMsg(await deleteExpense(e.id)))}>
          Видалити
        </button>
      </p>
      <Msg state={msg} />
    </>
  );
}

// ---------------------------------------------------------------------
// Реєстр витрат: миттєві фільтри як у макеті
// ---------------------------------------------------------------------
export function Register({ initialQuery = '', initialCategory = '', initialStatus = '' }: { initialQuery?: string; initialCategory?: string; initialStatus?: string }) {
  const hub = useContext(HubCtx)!;
  const [q, setQ] = useState(initialQuery);
  const [cat, setCat] = useState(initialCategory);
  const [st, setSt] = useState(initialStatus);
  const [day, setDay] = useState('');
  const cats = useMemo(() => [...new Set(hub.expenses.map((e) => e.category_id))].map((id) => ({ id, name: hub.names[id] ?? '' })).sort((a, b) => a.name.localeCompare(b.name, 'uk')), [hub]);
  const rows = hub.expenses.filter(
    (e) =>
      (!q || [e.title, e.vendor, e.number, e.comment, hub.names[e.category_id], e.project_id && hub.names[e.project_id]].some((x) => x && x.toLowerCase().includes(q.toLowerCase()))) &&
      (!cat || e.category_id === cat) &&
      (!st || e.status === st) &&
      (!day || e.expense_date === day),
  );
  return (
    <>
      <div className="row" style={{ marginBottom: 14 }}>
        <input placeholder="Пошук…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Пошук" />
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Категорія">
          <option value="">Усі категорії</option>
          {cats.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select value={st} onChange={(e) => setSt(e.target.value)} aria-label="Статус">
          <option value="">Усі статуси</option>
          {(Object.keys(STATUS_LABELS) as BudgetStatus[]).map((s) => (
            <option key={s} value={s}>{STATUS_LABELS[s]}</option>
          ))}
        </select>
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Дата" />
        <button
          type="button"
          className="kf-btn secondary"
          onClick={() => {
            setQ('');
            setCat('');
            setSt('');
            setDay('');
          }}
        >
          Скинути
        </button>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Дата</th>
              <th>Витрата / категорія</th>
              <th>Сума</th>
              <th>Статус</th>
              <th>Джерело</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td className="num">{e.expense_date}</td>
                <td>
                  <b>{e.title}</b>
                  {e.file_name && <span title={e.file_name}> 📎</span>}
                  <br />
                  <small>{[hub.names[e.category_id], e.project_id && hub.names[e.project_id], e.fromAds && 'з «Витрат на пошук»'].filter(Boolean).join(' · ')}</small>
                </td>
                <td className="num">{uah(e.amount)}</td>
                <td><StatusTagC status={e.status} /></td>
                <td>{SOURCE_LABELS[e.funding_source]}</td>
                <td><OpenExpense id={e.id} /></td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="muted">Нічого не знайдено</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted">Показано {rows.length} з {hub.expenses.length} · разом {uah(rows.reduce((a, e) => a + e.amount, 0))}</p>
    </>
  );
}

function StatusTagC({ status }: { status: BudgetStatus }) {
  const tone = { planned: '', pending: 'amber', approved: 'dark', rework: 'amber', paid: 'green', rejected: 'red' }[status];
  return <span className={`tag ${tone}`}>{STATUS_LABELS[status]}</span>;
}

// ---------------------------------------------------------------------
// Фінансування: надходження, повернення, перерозподіл, компенсація, транш
// ---------------------------------------------------------------------
export type ItemMoney = { plan: number; received: number; spent: number; balance: number };
// Транш / повернення в кабінеті заходу (з вибором статті кошторису)
export function FundingForm({ kind, items, projectId, today, info }: { kind: 'income' | 'refund'; items?: Opt[]; projectId: string; today: string; info?: Record<string, ItemMoney> }) {
  const [state, action] = useActionState<FormState, FormData>(saveFunding, {});
  useCloseOnOk(state);
  const router = useRouter();
  const [item, setItem] = useState('');
  const [sum, setSum] = useState('');
  const sent = useRef('');
  // Після траншу — розгорнути його напрям у таблиці фінансування
  useEffect(() => {
    if (state.ok && projectId && sent.current) router.replace(`/budget/events/${projectId}?tab=funding&open=${sent.current}`, { scroll: false });
  }, [state, projectId, router]);
  const cur = info?.[item || 'none'];
  const amount = parseAmount(sum) ?? 0;
  const sign = kind === 'refund' ? -1 : 1;
  return (
    <form action={action} onSubmit={() => (sent.current = item || 'none')}>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="project_id" value={projectId} />
      {items && items.length > 0 && (
        <label className="f">
          Стаття кошторису (цільове фінансування)
          <select name="estimate_item_id" value={item} onChange={(e) => setItem(e.target.value)}>
            <option value="">— без статті —</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>{i.name}</option>
            ))}
          </select>
        </label>
      )}
      <div className="form-grid">
        <label className="f">
          Сума
          <input name="amount" inputMode="decimal" required placeholder="0" value={sum} onChange={(e) => setSum(e.target.value)} />
        </label>
        <label className="f">
          Дата
          <input name="received_on" type="date" required defaultValue={today} />
        </label>
      </div>
      <label className="f">
        {kind === 'refund' ? 'Кому повернули' : 'Від кого'}
        <input name="source" maxLength={200} placeholder="партнер, фінвідділ, вуз" />
      </label>
      <label className="f">
        Коментар
        <input name="comment" maxLength={1000} />
      </label>
      {info && (
        <div className="info-box" style={{ marginBottom: 12 }}>
          <b>Поточний стан напряму</b>
          <br />План: {uah(cur?.plan ?? 0)} · Отримано: {uah(cur?.received ?? 0)} · Використано: {uah(cur?.spent ?? 0)}
          <br />{(cur?.balance ?? 0) < 0 ? <span className="red">Нестача: {uah(-(cur?.balance ?? 0))}</span> : <>Залишок: {uah(cur?.balance ?? 0)}</>}
          {amount > 0 && (() => {
            const after = (cur?.balance ?? 0) + sign * amount;
            return (
              <>
                <br />
                <b>Після запису:</b> отримано {uah((cur?.received ?? 0) + sign * amount)} · {after < 0 ? <span className="red">нестача {uah(-after)}</span> : <>залишок {uah(after)}</>}
              </>
            );
          })()}
        </div>
      )}
      <Msg state={state} />
      {!state.ok && <p><Submit>Записати</Submit></p>}
    </form>
  );
}

export function DeleteFundingBtn({ id, projectId }: { id: string; projectId: string }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  return (
    <>
      <button type="button" disabled={busy} className="kf-btn danger small" onClick={() => window.confirm('Видалити цей запис?') && start(async () => setErr((await deleteFunding(id, projectId)).error ?? ''))}>✕</button>
      {err && <small className="red"> {err}</small>}
    </>
  );
}

// ---------------------------------------------------------------------
// Регулярні платежі
// ---------------------------------------------------------------------
export function RecurringForm({ item, categories, entities, today }: { item?: BudgetRecurring; categories: Opt[]; entities: Opt[]; today: string }) {
  const [state, action] = useActionState<FormState, FormData>(saveRecurring, {});
  useCloseOnOk(state);
  return (
    <form action={action}>
      {item && <input type="hidden" name="id" value={item.id} />}
      <label className="f">
        Назва
        <input name="name" required maxLength={200} defaultValue={item?.name ?? ''} placeholder="Work.ua" />
      </label>
      <div className="form-grid">
        <label className="f">
          Тариф / постачальник
          <input name="vendor" maxLength={200} defaultValue={item?.vendor ?? ''} placeholder="Пакет «Бізнес» · ТОВ «…»" />
        </label>
        <label className="f">
          Вартість, грн
          <input name="amount" inputMode="decimal" required defaultValue={item ? String(item.amount) : ''} placeholder="0" />
        </label>
        <label className="f">
          Категорія
          <select name="category_id" required defaultValue={item?.category_id ?? ''}>
            <option value="">— оберіть —</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Періодичність
          <select name="period" defaultValue={item?.period ?? 'month'}>
            {Object.entries(PERIOD_LABELS).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Наступна оплата
          <input name="next_date" type="date" required defaultValue={item?.next_date ?? today} />
        </label>
        <label className="f">
          Нагадування
          <select name="remind_days" defaultValue={String(item?.remind_days ?? 7)}>
            {[...new Set([7, 14, 3, 1, 0, item?.remind_days ?? 7])].map((d) => (
              <option key={d} value={d}>{d === 0 ? 'У день оплати' : `За ${d} ${d === 1 ? 'день' : d < 5 ? 'дні' : 'днів'}`}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Платник (юрособа)
          <select name="legal_entity_id" defaultValue={item?.legal_entity_id ?? ''}>
            <option value="">— не вказано —</option>
            {entities.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="f">
          Коментар
          <input name="comment" maxLength={1000} defaultValue={item?.comment ?? ''} />
        </label>
      </div>
      <label className="chk">
        <input type="checkbox" name="is_active" defaultChecked={item?.is_active ?? true} /> Активний (нагадувати й рахувати в прогнозі)
      </label>
      <p className="muted">Нагадування з’явиться в «Моїх задачах» о 9:00.</p>
      <Msg state={state} />
      <p><Submit>{item ? 'Зберегти' : 'Додати сервіс'}</Submit></p>
    </form>
  );
}

export function PayForm({ item, today }: { item: BudgetRecurring; today: string }) {
  const [state, action] = useActionState<FormState, FormData>(payRecurring, {});
  useCloseOnOk(state);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={item.id} />
      <div className="form-grid">
        <label className="f">
          Дата оплати
          <input name="paid_on" type="date" required defaultValue={today} />
        </label>
        <label className="f">
          Сума, грн
          <input name="amount" inputMode="decimal" required defaultValue={String(item.amount)} />
        </label>
      </div>
      <p className="muted">Оплата потрапить у «Реєстр витрат» як оплачена, наступна дата зсунеться на період уперед.</p>
      <Msg state={state} />
      <p><Submit>Записати оплату</Submit></p>
    </form>
  );
}

export function DeleteRecurringBtn({ item }: { item: BudgetRecurring }) {
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<FormState>({});
  return (
    <>
      <button type="button" disabled={busy} className="kf-btn danger small" onClick={() => window.confirm(`Видалити сервіс «${item.name}»? Уже записані оплати залишаться в реєстрі.`) && start(async () => setMsg(await deleteRecurring(item.id)))}>
        Видалити сервіс
      </button>
      <Msg state={msg} />
    </>
  );
}

// ---------------------------------------------------------------------
// Івенти: новий захід, кошторис, підпис обкладинки
// ---------------------------------------------------------------------
export function EventForm({ today }: { today: string }) {
  const [state, action] = useActionState<FormState, FormData>(createEvent, {});
  return (
    <form action={action}>
      <label className="f">
        Назва
        <input name="title" required minLength={3} maxLength={300} placeholder="HR Business Forum" />
      </label>
      <div className="form-grid">
        <label className="f">
          Дата
          <input name="starts_on" type="date" required defaultValue={today} />
        </label>
        <label className="f">
          План, грн
          <input name="planned" inputMode="decimal" placeholder="0" />
        </label>
      </div>
      <label className="f">
        Підпис на обкладинці
        <input name="finance_label" maxLength={40} placeholder="KAN · FORUM" />
      </label>
      <p className="muted">Захід з’явиться і в «Розвиток і комунікації → Проєкти участі».</p>
      <Msg state={state} />
      <p><Submit>Створити івент</Submit></p>
    </form>
  );
}

export function LabelForm({ id, label }: { id: string; label: string }) {
  const [state, action] = useActionState<FormState, FormData>(saveEventLabel, {});
  useCloseOnOk(state);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <label className="f">
        Підпис на обкладинці
        <input name="finance_label" maxLength={40} defaultValue={label} />
      </label>
      <Msg state={state} />
      <p><Submit>Зберегти</Submit></p>
    </form>
  );
}

type Item = { id: string; parent_id: string | null; title: string; quantity: number | null; unit_price: number | null; planned: number };

export function EstimateForm({ projectId, parents, item }: { projectId: string; parents: Opt[]; item?: Item }) {
  const [state, action] = useActionState<FormState, FormData>(saveEstimateItem, {});
  useCloseOnOk(state);
  const [qty, setQty] = useState(item?.quantity != null ? String(item.quantity) : '');
  const [price, setPrice] = useState(item?.unit_price != null ? String(item.unit_price) : '');
  const num = (s: string) => s.replace(',', '.').replace(/[^\d.]/g, '');
  const auto = Number(qty) > 0 && price !== '' ? Number(qty) * Number(price) : null;
  return (
    <form action={action}>
      <input type="hidden" name="project_id" value={projectId} />
      {item && <input type="hidden" name="id" value={item.id} />}
      <label className="f">
        Назва
        <input name="title" required maxLength={300} defaultValue={item?.title ?? ''} placeholder="Поліграфія" />
      </label>
      <label className="f">
        Входить у статтю
        <select name="parent_id" defaultValue={item?.parent_id ?? ''}>
          <option value="">— це основна стаття —</option>
          {parents.filter((p) => p.id !== item?.id).map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </label>
      <div className="form-grid">
        <label className="f">
          Кількість
          <input name="quantity" inputMode="decimal" value={qty} onChange={(e) => setQty(num(e.target.value))} />
        </label>
        <label className="f">
          Ціна
          <input name="unit_price" inputMode="decimal" value={price} onChange={(e) => setPrice(num(e.target.value))} />
        </label>
        <label className="f">
          План
          {auto != null ? <input value={uah(auto)} readOnly /> : <input name="planned" inputMode="decimal" defaultValue={item ? String(item.planned) : ''} placeholder="0" />}
        </label>
      </div>
      <Msg state={state} />
      <p><Submit>{item ? 'Зберегти статтю' : 'Додати статтю'}</Submit></p>
    </form>
  );
}

export function DeleteItemBtn({ id, projectId, title, hasKids }: { id: string; projectId: string; title: string; hasKids: boolean }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  return (
    <>
      <button type="button" disabled={busy} className="kf-btn danger small" aria-label={`Видалити «${title}»`} onClick={() => window.confirm(`Видалити «${title}»${hasKids ? ' разом з підстаттями' : ''}?`) && start(async () => setErr((await deleteEstimateItem(id, projectId)).error ?? ''))}>✕</button>
      {err && <small className="red"> {err}</small>}
    </>
  );
}

// ---------------------------------------------------------------------
// Календар: день → діалог з платежами
// ---------------------------------------------------------------------
export type DayItem = { key: string; title: string; amount: number; status: BudgetStatus | 'recurring'; expenseId?: string; late?: boolean };

export function DayCell({ date, day, items, today }: { date: string; day: number; items: DayItem[]; today: boolean }) {
  const [open, setOpen] = useState(false);
  const hub = useContext(HubCtx);
  return (
    <>
      <button type="button" className={`day ${today ? 'today' : ''}`} onClick={() => setOpen(true)}>
        {day}
        {items.map((x) => (
          <span key={x.key} className={x.status === 'paid' ? 'paid' : x.late ? 'late' : ''}>
            {x.title}
            <br />
            {uah(x.amount)}
          </span>
        ))}
      </button>
      {open && (
        <Modal title={date} onClose={() => setOpen(false)}>
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Платіж</th><th>Сума</th><th>Статус</th><th /></tr>
              </thead>
              <tbody>
                {items.map((x) => (
                  <tr key={x.key}>
                    <td>{x.title}</td>
                    <td className="num">{uah(x.amount)}</td>
                    <td>{x.status === 'recurring' ? <span className="tag">Регулярний платіж</span> : <StatusTagC status={x.status} />}</td>
                    <td>
                      {x.expenseId ? (
                        <button
                          type="button"
                          className="kf-btn secondary"
                          onClick={() => {
                            setOpen(false);
                            hub?.open(x.expenseId!);
                          }}
                        >
                          Деталі
                        </button>
                      ) : (
                        <Link className="kf-btn secondary" href="/budget/recurring">Деталі</Link>
                      )}
                    </td>
                  </tr>
                ))}
                {!items.length && (
                  <tr><td colSpan={4} className="muted">Платежів цього дня немає</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <p><AddExpense label="+ Витрата на цей день" cls="secondary" /></p>
        </Modal>
      )}
    </>
  );
}

// ---------------------------------------------------------------------
// Звіти: конструктор, друк, Word, архів
// ---------------------------------------------------------------------

export function Constructor({ from, to, title = 'Фінансовий звіт HR', picked }: { from: string; to: string; title?: string; picked?: string[] }) {
  const [format, setFormat] = useState('pdf');
  const { close } = useDlg();
  return (
    <form
      action="/budget/reports/view"
      method="get"
      onSubmit={(e) => {
        if (format === 'xlsx') {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          window.location.href = `/api/budget-export?from=${f.get('from')}&to=${f.get('to')}`;
          close();
        }
      }}
    >
      <label className="f">
        Назва
        <input name="title" defaultValue={title} maxLength={200} />
      </label>
      <div className="grid">
        <label className="f">
          Початок
          <input name="from" type="date" defaultValue={from} required />
        </label>
        <label className="f">
          Кінець
          <input name="to" type="date" defaultValue={to} required />
        </label>
      </div>
      <label className="f">
        Формат
        <select name="format" value={format} onChange={(e) => setFormat(e.target.value)}>
          <option value="pdf">PDF / друк</option>
          <option value="doc">Word</option>
          <option value="xlsx">Excel (реєстр витрат)</option>
        </select>
      </label>
      {REPORT_SECTIONS.map(([k, l]) => (
        <label key={k} className="chk">
          <input type="checkbox" name="s" value={k} defaultChecked={!picked || picked.includes(k)} /> {l}
        </label>
      ))}
      <p><button type="submit" className="kf-btn primary bg-accent text-on-accent">Попередній перегляд</button></p>
    </form>
  );
}

// Друк звіту окремим вікном (як у макеті) і збереження у Word
export function PaperActions({ word, archive }: { word?: boolean; archive?: { title: string; kind: string; params: string } }) {
  const [state, action] = useActionState<FormState, FormData>(archiveReport, {});
  const paper = () => document.getElementById('printpaper')?.outerHTML ?? '';
  const snap = useRef<HTMLInputElement>(null);
  const css = '<style>body{font:14px Arial;padding:30px;color:#172b48}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}th{background:#edf3fb}.paper-head{background:#174b95;color:#fff;padding:20px}.paper-head h2{color:#fff}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}</style>';
  useEffect(() => {
    if (word) {
      const t = setTimeout(() => document.getElementById('kf-word')?.click(), 300);
      return () => clearTimeout(t);
    }
  }, [word]);
  return (
    <div className="row no-print" style={{ margin: '0 0 16px' }}>
      <button
        type="button"
        className="kf-btn primary bg-accent text-on-accent"
        onClick={() => {
          const w = window.open('', '_blank');
          if (!w) return window.print();
          w.document.write(`<html><meta charset="utf-8"><title>Звіт KAN</title>${css}${paper()}</html>`);
          w.document.close();
          w.focus();
          w.print();
        }}
      >
        Друк / PDF
      </button>
      <button
        id="kf-word"
        type="button"
        className="kf-btn secondary"
        onClick={() => {
          const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8">${css}</head><body>${paper()}</body></html>`;
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob(['\ufeff', html], { type: 'application/msword' }));
          a.download = `${(archive?.title ?? 'Звіт').replace(/[\\/:*?"<>|]/g, '_')}.doc`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }}
      >
        Word
      </button>
      {archive && (
        <form action={action} className="row">
          <input type="hidden" name="title" value={archive.title} />
          <input type="hidden" name="kind" value={archive.kind} />
          <input type="hidden" name="params" value={archive.params} />
          <input type="hidden" name="snapshot" ref={snap} />
          <Submit cls="secondary" onClick={() => snap.current && (snap.current.value = paper())}>Зберегти в архів</Submit>
          {state.ok && <span className="ok-note">{state.ok}</span>}
          {state.error && <span className="err-note">{state.error}</span>}
        </form>
      )}
    </div>
  );
}

export function DeleteReportBtn({ id }: { id: string }) {
  const [busy, start] = useTransition();
  return (
    <button type="button" disabled={busy} className="kf-btn danger small" aria-label="Прибрати з архіву" onClick={() => window.confirm('Прибрати звіт з архіву?') && start(async () => void (await deleteReport(id)))}>✕</button>
  );
}

// Пошук документів (миттєво, як у макеті)
export function DocFilter({ children, total }: { children: ReactNode; total: number }) {
  const [q, setQ] = useState('');
  const [d, setD] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let shown = 0;
    ref.current?.querySelectorAll<HTMLElement>('[data-doc]').forEach((el) => {
      const ok = (!q || (el.dataset.doc ?? '').toLowerCase().includes(q.toLowerCase())) && (!d || el.dataset.date === d);
      el.style.display = ok ? '' : 'none';
      if (ok) shown += 1;
    });
    const c = document.getElementById('doc-count');
    if (c) c.textContent = `${shown} з ${total}`;
  }, [q, d, total]);
  return (
    <>
      <div className="row" style={{ marginBottom: 16 }}>
        <input placeholder="Пошук документа" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Пошук документа" />
        <input type="date" value={d} onChange={(e) => setD(e.target.value)} aria-label="Дата документа" />
        <button type="button" className="kf-btn secondary" onClick={() => { setQ(''); setD(''); }}>Усі дати</button>
        <small id="doc-count">{total} з {total}</small>
      </div>
      <div ref={ref} className="grid">{children}</div>
    </>
  );
}
