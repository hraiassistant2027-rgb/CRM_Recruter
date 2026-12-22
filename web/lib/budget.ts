// Бюджет на підбір: розрахунки план/факт, регулярні платежі, кошторис заходу.
// Реклама вакансій береться з рахунків «Витрат на пошук» (ad_invoices) як оплачені витрати.

export type BudgetStatus = 'planned' | 'pending' | 'approved' | 'rework' | 'paid' | 'rejected';
export type FundingSource = 'direct' | 'received' | 'personal';
export type ItemApproval = 'pending' | 'approved' | 'rejected';
export type FundingKind = 'income' | 'refund' | 'transfer' | 'compensation';
export type RecurringPeriod = 'month' | 'quarter' | 'half_year' | 'year';

export type BudgetCategory = { id: string; name: string; code: string | null; color: string; sort_order: number; is_active: boolean; parent_id?: string | null; comment?: string | null };

export type BudgetExpense = {
  id: string;
  category_id: string;
  title: string;
  amount: number;
  expense_date: string;
  status: BudgetStatus;
  vendor: string | null;
  number: string | null;
  legal_entity_id: string | null;
  vacancy_id: string | null;
  project_id: string | null;
  estimate_item_id: string | null;
  recurring_id: string | null;
  comment: string | null;
  approval_note: string | null;
  approved_by: string | null;
  approved_at: string | null;
  file_name: string | null;
  created_by: string | null;
  funding_source: FundingSource;
  approved_amount: number | null;
  mime_type?: string | null;
  created_at?: string;
  // Особисті кошти: дата компенсації співробітнику з отриманих коштів
  compensated_at?: string | null;
  // Особисті кошти: хто оплатив; скільки вже компенсовано (сума операцій компенсації)
  paid_by?: string | null;
  compensated?: number;
  compensations?: Compensation[];
  // Кількість документів, прив'язаних до витрати (таблиця budget_documents)
  doc_count?: number;
  // true — рядок з «Витрат на пошук» (рахунок за рекламу), лише для перегляду
  fromAds?: boolean;
};

export type BudgetPlan = { category_id: string; month: string; amount: number };

export type BudgetRecurring = {
  id: string;
  category_id: string;
  name: string;
  vendor: string | null;
  amount: number;
  period: RecurringPeriod;
  next_date: string;
  remind_days: number;
  legal_entity_id: string | null;
  is_active: boolean;
  comment: string | null;
  task_id: string | null;
};

export type EstimateItem = {
  id: string;
  project_id: string;
  parent_id: string | null;
  title: string;
  quantity: number | null;
  unit_price: number | null;
  planned: number;
  sort_order: number;
  approval?: ItemApproval;
};

export type DocType = 'receipt' | 'invoice' | 'contract' | 'act' | 'estimate' | 'payment' | 'approval' | 'other';
export const DOC_TYPES: DocType[] = ['receipt', 'invoice', 'contract', 'act', 'estimate', 'payment', 'approval', 'other'];
export const DOC_TYPE_LABELS: Record<DocType, string> = {
  receipt: 'Чек',
  invoice: 'Рахунок',
  contract: 'Договір',
  act: 'Акт',
  estimate: 'Кошторис',
  payment: 'Підтвердження оплати',
  approval: 'Підтвердження погодження',
  other: 'Інший документ',
};
// Документ бюджету: один запис — один файл; видно і в заході, і в «Чеках та документах»
export type BudgetDocument = {
  id: string;
  project_id: string | null;
  estimate_item_id: string | null;
  expense_id: string | null;
  title: string;
  doc_type: DocType;
  doc_date: string | null;
  comment: string | null;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
  created_by: string | null;
  created_at: string;
};
// Формат файлу для картки: PDF, JPG…
export const fileExt = (name: string) => (name.includes('.') ? name.split('.').pop()!.toUpperCase().slice(0, 5) : 'ФАЙЛ');
export const fileSize = (n: number | null) => (n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} КБ` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`);

export type Funding = {
  id: string;
  project_id: string | null;
  estimate_item_id?: string | null;
  kind: FundingKind;
  amount: number;
  received_on: string;
  source: string | null;
  comment: string | null;
  recurring_id?: string | null;
  expense_id?: string | null;
  category_id?: string | null;
  transfer_id?: string | null;
  recipient?: string | null;
  comp_source?: 'direct' | 'received' | null;
  created_at?: string;
};
export type Compensation = { id: string; amount: number; date: string; recipient: string | null; source: string | null; comp_source: 'direct' | 'received' | null; comment: string | null };

export const BUDGET_STATUSES: BudgetStatus[] = ['planned', 'pending', 'approved', 'rework', 'paid', 'rejected'];
export const STATUS_LABELS: Record<BudgetStatus, string> = {
  planned: 'Заплановано',
  pending: 'Очікує погодження',
  approved: 'Погоджено',
  rework: 'Потребує доопрацювання',
  paid: 'Оплачено',
  rejected: 'Відхилено',
};
export const STATUS_TONES: Record<BudgetStatus, 'neutral' | 'ok' | 'warn' | 'danger' | 'dark'> = {
  planned: 'neutral',
  pending: 'warn',
  approved: 'dark',
  rework: 'warn',
  paid: 'ok',
  rejected: 'danger',
};
export const SOURCE_LABELS: Record<FundingSource, string> = { direct: 'Пряма оплата', received: 'Отримані кошти', personal: 'Особисті кошти співробітника' };
export const FUNDING_LABELS: Record<FundingKind, string> = { income: 'Надходження', refund: 'Повернення', transfer: 'Перерозподіл', compensation: 'Компенсація співробітнику' };
export const COMP_SOURCE_LABELS = { direct: 'Компанія напряму', received: 'З отриманих коштів' } as const;
export const PERIOD_LABELS: Record<RecurringPeriod, string> = { month: 'Щомісяця', quarter: 'Щокварталу', half_year: 'Раз на пів року', year: 'Щороку' };
export const PERIOD_MONTHS: Record<RecurringPeriod, number> = { month: 1, quarter: 3, half_year: 6, year: 12 };
export const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
export const MONTHS_SHORT = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];

export function isStatus(v: string): v is BudgetStatus {
  return (BUDGET_STATUSES as string[]).includes(v);
}

// Витрата, що вже не «зобов'язання»: оплачена або відхилена
export const isOpen = (e: Pick<BudgetExpense, 'status'>) => e.status !== 'paid' && e.status !== 'rejected';

// Дата + N місяців; 31 січня + 1 міс → 28/29 лютого
export function addMonths(date: string, months: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7)) - 1 + months;
  const d = Number(date.slice(8, 10));
  const ty = y + Math.floor(m / 12);
  const tm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${ty}-${String(tm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export function nextDate(date: string, period: RecurringPeriod): string {
  return addMonths(date, PERIOD_MONTHS[period]);
}

// Скільки коштує регулярний платіж за рік
export function yearlyCost(r: Pick<BudgetRecurring, 'amount' | 'period'>): number {
  return (r.amount * 12) / PERIOD_MONTHS[r.period];
}

// Дати майбутніх оплат регулярного платежу в межах [from, to]
export function occurrences(r: Pick<BudgetRecurring, 'next_date' | 'period' | 'is_active'>, from: string, to: string, max = 60): string[] {
  if (!r.is_active) return [];
  const out: string[] = [];
  let d = r.next_date;
  let i = 0;
  while (d <= to && i < max) {
    if (d >= from) out.push(d);
    i += 1;
    d = addMonths(r.next_date, PERIOD_MONTHS[r.period] * i);
  }
  return out;
}

// Рахунки «Витрат на пошук» як оплачені витрати статті «Реклама вакансій»
export function adExpenses(
  invoices: { id: string; source_id: string; amount: number; paid_on: string; number: string | null; legal_entity_id: string | null; kind: string; comment: string | null }[],
  adsCategoryId: string,
  sourceName: (id: string) => string,
): BudgetExpense[] {
  return invoices.map((i) => ({
    id: `ad-${i.id}`,
    category_id: adsCategoryId,
    title: `${sourceName(i.source_id)} · ${i.kind === 'package' ? 'пакет публікацій' : 'підписка'}`,
    amount: i.amount,
    expense_date: i.paid_on,
    status: 'paid',
    vendor: sourceName(i.source_id),
    number: i.number,
    legal_entity_id: i.legal_entity_id,
    vacancy_id: null,
    project_id: null,
    estimate_item_id: null,
    recurring_id: null,
    comment: i.comment,
    approval_note: null,
    approved_by: null,
    approved_at: null,
    file_name: null,
    created_by: null,
    funding_source: 'direct',
    approved_amount: null,
    fromAds: true,
  }));
}

export type CategoryRow = { category: BudgetCategory; plan: number; fact: number; open: number; left: number; share: number };

// План / факт / зобов'язання за статтями в межах [from, to]
export function byCategory(categories: BudgetCategory[], plans: BudgetPlan[], expenses: BudgetExpense[], from: string, to: string): CategoryRow[] {
  const inRange = (d: string) => d >= from && d <= to;
  const factTotal = expenses.filter((e) => e.status === 'paid' && inRange(e.expense_date)).reduce((a, e) => a + e.amount, 0);
  return categories
    .map((c) => {
      const plan = plans.filter((p) => p.category_id === c.id && inRange(p.month)).reduce((a, p) => a + p.amount, 0);
      const mine = expenses.filter((e) => e.category_id === c.id && inRange(e.expense_date));
      const fact = mine.filter((e) => e.status === 'paid').reduce((a, e) => a + e.amount, 0);
      const open = mine.filter(isOpen).reduce((a, e) => a + e.amount, 0);
      return { category: c, plan, fact, open, left: plan - fact - open, share: factTotal ? fact / factTotal : 0 };
    })
    .filter((r) => r.category.is_active || r.plan || r.fact || r.open);
}

export type MonthRow = { month: string; plan: number; fact: number; open: number };

// План / факт по місяцях року
export function byMonth(year: number, plans: BudgetPlan[], expenses: BudgetExpense[]): MonthRow[] {
  return Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`;
    const mine = expenses.filter((e) => e.expense_date.startsWith(m));
    return {
      month: `${m}-01`,
      plan: plans.filter((p) => p.month.startsWith(m)).reduce((a, p) => a + p.amount, 0),
      fact: mine.filter((e) => e.status === 'paid').reduce((a, e) => a + e.amount, 0),
      open: mine.filter(isOpen).reduce((a, e) => a + e.amount, 0),
    };
  });
}

export type Approval = { state: ItemApproval | 'mixed'; yes: number; no: number; total: number };
export type EstimateRow = { item: EstimateItem; level: 0 | 1; plan: number; fact: number; children: number; approval: Approval; count: number };

// Погодження кількох кінцевих статей: усі однакові — їхній статус, інакше «змішаний»
export function approvalOf(states: (ItemApproval | undefined)[]): Approval {
  const yes = states.filter((s) => s === 'approved').length;
  const no = states.filter((s) => s === 'rejected').length;
  const total = states.length;
  const state = !total || yes + no === 0 ? 'pending' : yes === total ? 'approved' : no === total ? 'rejected' : 'mixed';
  return { state, yes, no, total };
}

// Факт статті — сума оплачених витрат, прив'язаних до неї (єдине джерело правди)
export function estimateRows(
  items: EstimateItem[],
  expenses: Pick<BudgetExpense, 'status' | 'estimate_item_id' | 'amount'>[],
): { rows: EstimateRow[]; plan: number; fact: number; unassigned: number; approval: Approval; rejected: number; pending: number } {
  const paid = expenses.filter((e) => e.status === 'paid');
  const factOf = (id: string) => paid.filter((e) => e.estimate_item_id === id).reduce((a, e) => a + e.amount, 0);
  const countOf = (id: string) => expenses.filter((e) => e.estimate_item_id === id && e.status !== 'rejected').length;
  const sort = (a: EstimateItem, b: EstimateItem) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, 'uk');
  const rows: EstimateRow[] = [];
  const leaves: (ItemApproval | undefined)[] = [];
  // Відхилення (правка Анни 22.12): сума плану кінцевих статей з ✕; погоджені (✓) — 0; без рішення — окремо
  let rejected = 0;
  let pending = 0;
  const decide = (i: EstimateItem, p: number) => {
    if (i.approval === 'rejected') rejected += p;
    else if (i.approval !== 'approved') pending += p;
  };
  let plan = 0;
  let fact = 0;
  for (const top of items.filter((i) => !i.parent_id).sort(sort)) {
    const kids = items.filter((i) => i.parent_id === top.id).sort(sort);
    const kidRows = kids.map((k): EstimateRow => ({ item: k, level: 1, plan: k.planned, fact: factOf(k.id), children: 0, approval: approvalOf([k.approval]), count: countOf(k.id) }));
    const p = kids.length ? kidRows.reduce((a, r) => a + r.plan, 0) : top.planned;
    const f = factOf(top.id) + kidRows.reduce((a, r) => a + r.fact, 0);
    const own = kids.length ? kids.map((k) => k.approval) : [top.approval];
    leaves.push(...own);
    if (kids.length) kidRows.forEach((r) => decide(r.item, r.plan));
    else decide(top, top.planned);
    rows.push({ item: top, level: 0, plan: p, fact: f, children: kids.length, approval: approvalOf(own), count: countOf(top.id) }, ...kidRows);
    plan += p;
    fact += f;
  }
  const unassigned = paid.filter((e) => !e.estimate_item_id).reduce((a, e) => a + e.amount, 0);
  return { rows, plan, fact: fact + unassigned, unassigned, approval: approvalOf(leaves), rejected, pending };
}

// Розбір суми, введеної в клітинку «Факт»: цифри, пробіли, кома або крапка, до 2 знаків після коми, не від'ємна
export function parseAmount(raw: string): number | null {
  const t = raw.replace(/[\s\u00a0]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n <= 100000000 ? n : null;
}

// Отримані кошти: надходження, компенсації і перерозподіл (± за напрямом) мінус повернення
// Компенсація співробітнику не є надходженням: з отриманих коштів вона йде у «Використано»
export const fundingSign = (f: Pick<Funding, 'kind' | 'amount'>) => (f.kind === 'refund' ? -Math.abs(f.amount) : f.kind === 'compensation' ? 0 : f.amount);
export function fundingTotals(funding: Pick<Funding, 'kind' | 'amount'>[]) {
  const income = funding.filter((f) => f.kind === 'income' || f.kind === 'transfer').reduce((a, f) => a + f.amount, 0);
  const refund = funding.filter((f) => f.kind === 'refund').reduce((a, f) => a + f.amount, 0);
  return { income, refund, net: income - refund };
}

// Витрата «використала» отримані кошти: оплачена з них, або особисті кошти, компенсовані з отриманих
export const usesReceived = (e: Pick<BudgetExpense, 'status' | 'funding_source'>) => e.status === 'paid' && e.funding_source === 'received';
// Компенсація з отриманих коштів — теж використання отриманих коштів (за напрямом самого запису компенсації)
export const compUsesReceived = (f: Pick<Funding, 'kind' | 'comp_source'>) => f.kind === 'compensation' && f.comp_source === 'received';
// Борг перед співробітником за витрату з особистих коштів
export const debtOf = (e: Pick<BudgetExpense, 'status' | 'funding_source' | 'amount' | 'compensated'>) =>
  e.status === 'paid' && e.funding_source === 'personal' ? Math.max(0, Math.round((e.amount - (e.compensated ?? 0)) * 100) / 100) : 0;
export const compStatus = (e: Pick<BudgetExpense, 'amount' | 'compensated'>) =>
  (e.compensated ?? 0) <= 0 ? 'Не компенсовано' : (e.compensated ?? 0) >= e.amount - 0.005 ? 'Повністю компенсовано' : 'Частково компенсовано';

export type Tranche = { id?: string; label: string; date: string; amount: number };
export type FundingRow = { id: string | null; title: string; level: number; received: number; spent: number; left: number; short: number; tranches: Tranche[] };

// Цільове фінансування заходу за конкретною статтею / підстаттею (за id, не за назвою).
// Баланс = отримано − використано − повернено ± перерозподіл; Залишок = max(0, баланс); Нестача = min(0, баланс).
// Кошти на батьківську статтю не розносяться по підстаттях. «Разом» не гасить нестачу одного напряму залишком іншого.
export function fundingByItem(
  items: Pick<EstimateItem, 'id' | 'parent_id' | 'title' | 'sort_order'>[],
  funding: (Pick<Funding, 'kind' | 'amount' | 'estimate_item_id'> & { id?: string; received_on?: string; comp_source?: Funding['comp_source'] })[],
  expenses: Pick<BudgetExpense, 'status' | 'estimate_item_id' | 'amount' | 'funding_source'>[],
) {
  const known = new Set(items.map((i) => i.id));
  const key = (id: string | null | undefined) => (id && known.has(id) ? id : null);
  const used = expenses.filter(usesReceived);
  const comps = funding.filter(compUsesReceived);
  funding = funding.filter((f) => f.kind !== 'compensation');
  const keys = new Set<string | null>([...funding.map((f) => key(f.estimate_item_id)), ...used.map((e) => key(e.estimate_item_id)), ...comps.map((f) => key(f.estimate_item_id))]);
  const sort = (a: { sort_order: number }, b: { sort_order: number }) => a.sort_order - b.sort_order;
  const order: { id: string; title: string; level: number }[] = [];
  for (const t of items.filter((i) => !i.parent_id).sort(sort)) {
    order.push({ id: t.id, title: t.title, level: 0 });
    for (const k of items.filter((i) => i.parent_id === t.id).sort(sort)) order.push({ id: k.id, title: `${t.title} → ${k.title}`, level: 1 });
  }
  const rows: FundingRow[] = [...order.filter((o) => keys.has(o.id)), ...(keys.has(null) ? [{ id: null, title: 'Без статті', level: 0 }] : [])].map((r) => {
    const own = funding.filter((f) => key(f.estimate_item_id) === r.id);
    const received = own.reduce((a, f) => a + fundingSign(f), 0);
    const spent = used.filter((e) => key(e.estimate_item_id) === r.id).reduce((a, e) => a + e.amount, 0)
      + comps.filter((f) => key(f.estimate_item_id) === r.id).reduce((a, f) => a + f.amount, 0);
    const balance = Math.round((received - spent) * 100) / 100;
    const incomes = own.filter((f) => f.kind === 'income').sort((a, b) => (a.received_on ?? '').localeCompare(b.received_on ?? ''));
    const tranches = incomes.map((f, i) => ({ id: f.id, label: i ? `Додатковий транш №${i}` : 'Початковий транш', date: f.received_on ?? '', amount: f.amount }));
    return { ...r, received, spent, left: Math.max(0, balance), short: Math.min(0, balance), tranches };
  });
  const sum = (k: 'received' | 'spent' | 'left' | 'short') => rows.reduce((a, r) => a + r[k], 0);
  return { rows, received: sum('received'), spent: sum('spent'), left: sum('left'), short: sum('short') };
}

// Частка оплачених витрат, підтверджених документом (чек, рахунок, акт)
export function documentCoverage(expenses: BudgetExpense[]): { total: number; withDoc: number; share: number; missing: number } {
  const paid = expenses.filter((e) => e.status === 'paid' && !e.fromAds);
  const total = paid.reduce((a, e) => a + e.amount, 0);
  const hasDoc = (e: BudgetExpense) => (e.doc_count ?? 0) > 0 || !!e.file_name;
  const withDoc = paid.filter(hasDoc).reduce((a, e) => a + e.amount, 0);
  return { total, withDoc, share: total ? withDoc / total : 1, missing: paid.filter((e) => !hasDoc(e)).length };
}

export const pct = (n: number) => `${Math.round(n * 100)}%`;
export const shortDate = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');

// Гроші у форматі макета: «152 107 ₴»
export const uah = (n: number) => `${Math.round(n).toLocaleString('uk-UA')}\u00a0₴`;

// Фінансовий підсумок заходу: план (кошторис), факт, отримані кошти, документи, статус і фінансове закриття
export function eventSummary(
  ev: { starts_on: string | null; ends_on: string | null; items: EstimateItem[]; funding: Funding[]; expenses: BudgetExpense[] },
  today: string,
) {
  const est = estimateRows(ev.items, ev.expenses);
  const fund = fundingByItem(ev.items, ev.funding, ev.expenses);
  const docs = documentCoverage(ev.expenses);
  const pending = ev.expenses.filter((e) => e.status === 'pending' || e.status === 'rework').length;
  const open = ev.expenses.filter(isOpen).reduce((a, e) => a + e.amount, 0);
  const end = ev.ends_on ?? ev.starts_on;
  const status: 'done' | 'planned' | 'pending' = pending ? 'pending' : end && end < today ? 'done' : 'planned';
  const closed = status === 'done' && !open && docs.missing === 0 && fund.left < 0.01 && fund.short > -0.01;
  // Особисті кошти, ще не компенсовані співробітнику
  const owed = ev.expenses.filter((e) => debtOf(e) > 0);
  return { plan: est.plan, fact: est.fact, rows: est.rows, unassigned: est.unassigned, approval: est.approval, rejected: est.rejected, pending: est.pending, fund, docs, open, status, closed, owed };
}
export const EVENT_STATUS_LABELS = { done: 'Завершено', planned: 'Заплановано', pending: 'Очікує погодження' } as const;

// ---------------------------------------------------------------------
// Напрями фінансування (№07): івент (увесь), стаття кошторису, регулярний платіж, окрема витрата,
// стаття бюджету (категорія / підстаття), «Загальні витрати». Ключ: 'event:id', 'item:id', 'recurring:id',
// 'expense:id', 'category:id', 'general'.
// ---------------------------------------------------------------------
export type DirKind = 'event' | 'item' | 'recurring' | 'expense' | 'category' | 'general';
export const GENERAL = 'general';
export function parseDir(key: string): { kind: DirKind; id: string | null } | null {
  if (key === GENERAL) return { kind: 'general', id: null };
  const m = /^(event|item|recurring|expense|category):([0-9a-f-]{36})$/i.exec(key);
  return m ? { kind: m[1] as DirKind, id: m[2] } : null;
}
// Колонки запису фінансування для напряму
export function dirColumns(key: string) {
  const d = parseDir(key);
  if (!d) return null;
  return {
    project_id: d.kind === 'event' ? d.id : null,
    estimate_item_id: d.kind === 'item' ? d.id : null,
    recurring_id: d.kind === 'recurring' ? d.id : null,
    expense_id: d.kind === 'expense' ? d.id : null,
    category_id: d.kind === 'category' ? d.id : null,
  };
}
// Напрям запису фінансування (для компенсації expense_id — це витрата, за яку компенсовано, а не напрям)
export function dirOfFunding(f: Pick<Funding, 'kind' | 'project_id' | 'estimate_item_id' | 'recurring_id' | 'expense_id' | 'category_id'>): string {
  if (f.kind !== 'compensation' && f.expense_id) return `expense:${f.expense_id}`;
  if (f.recurring_id) return `recurring:${f.recurring_id}`;
  if (f.category_id) return `category:${f.category_id}`;
  if (f.estimate_item_id) return `item:${f.estimate_item_id}`;
  if (f.project_id) return `event:${f.project_id}`;
  return GENERAL;
}

// income / refund / tin / tout — надходження, повернення, вхідні й вихідні перерозподіли; received = чисте отримане
export type DirBalance = { income: number; refund: number; tin: number; tout: number; received: number; spent: number; balance: number };
export const EMPTY_BALANCE: DirBalance = { income: 0, refund: 0, tin: 0, tout: 0, received: 0, spent: 0, balance: 0 };
type BalExpense = Pick<BudgetExpense, 'id' | 'status' | 'funding_source' | 'amount' | 'project_id' | 'estimate_item_id' | 'recurring_id' | 'category_id'>;

// Залишки за напрямами: отримано (надходження ± перерозподіл − повернення), використано (оплачені з отриманих коштів витрати
// і компенсації з отриманих коштів), баланс. Як і в таблиці траншів заходу, кожен напрям рахується точно: захід — лише кошти
// без статті, стаття кошторису — лише своя, без підстатей (без подвійного рахунку між батьківськими й дочірніми).
// Витрата без заходу йде в найточніший напрям, на який виділено кошти: витрата → регулярний платіж → стаття бюджету → батьківська
// стаття → «Загальні витрати». Кожна витрата рахується один раз.
export function directionBalances(
  funding: Pick<Funding, 'kind' | 'amount' | 'project_id' | 'estimate_item_id' | 'recurring_id' | 'expense_id' | 'category_id' | 'comp_source'>[],
  expenses: BalExpense[],
  parentOf: (categoryId: string) => string | null,
) {
  const map = new Map<string, DirBalance>();
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const add = (key: string, field: 'received' | 'spent', n: number, kind?: FundingKind) => {
    const b = map.get(key) ?? { ...EMPTY_BALANCE };
    b[field] = r2(b[field] + n);
    if (kind === 'income') b.income = r2(b.income + n);
    if (kind === 'refund') b.refund = r2(b.refund - n);
    if (kind === 'transfer' && n > 0) b.tin = r2(b.tin + n);
    if (kind === 'transfer' && n < 0) b.tout = r2(b.tout - n);
    b.balance = r2(b.received - b.spent);
    map.set(key, b);
  };
  const funded = new Set<string>();
  for (const f of funding) {
    if (f.kind === 'compensation') continue;
    const key = dirOfFunding(f);
    funded.add(key);
    add(key, 'received', fundingSign(f), f.kind);
  }
  for (const e of expenses) {
    if (!usesReceived(e)) continue;
    let key: string;
    if (e.project_id) {
      key = funded.has(`expense:${e.id}`) ? `expense:${e.id}` : e.estimate_item_id ? `item:${e.estimate_item_id}` : `event:${e.project_id}`;
    } else {
      const parent = parentOf(e.category_id);
      const chain = [`expense:${e.id}`, e.recurring_id ? `recurring:${e.recurring_id}` : '', `category:${e.category_id}`, parent ? `category:${parent}` : ''].filter(Boolean);
      key = chain.find((k) => funded.has(k)) ?? GENERAL;
    }
    add(key, 'spent', e.amount);
  }
  for (const f of funding) {
    if (!compUsesReceived(f)) continue;
    const key = dirOfFunding(f);
    add(key, 'spent', f.amount);
  }
  return map;
}

// Правка «Синхронізація» (22.12): зелена галочка ✓ у кошторисі = розрахунки за статтею завершено.
// Лише тоді невикористані отримані кошти статті доступні для перерозподілу. Стаття з підпунктами — коли ✓ у всіх підпунктах.
export function doneItems(items: Pick<EstimateItem, 'id' | 'parent_id' | 'approval'>[]): Set<string> {
  const done = new Set<string>();
  for (const i of items) {
    const kids = items.filter((k) => k.parent_id === i.id);
    if (kids.length ? kids.every((k) => k.approval === 'approved') : i.approval === 'approved') done.add(i.id);
  }
  return done;
}
export const NOT_DONE = 'Стаття ще без зеленої галочки ✓ — її кошти стануть доступні для перерозподілу після позначки в кошторисі';
// Доступно для перерозподілу з напряму: реальний невикористаний залишок отриманих коштів; для статті кошторису — лише з ✓
export function availableFor(key: string, balance: number, done: Set<string>): { available: number; lock?: string } {
  const d = parseDir(key);
  if (d?.kind === 'item' && d.id && !done.has(d.id)) return { available: 0, lock: NOT_DONE };
  return { available: Math.max(0, Math.round(balance * 100) / 100) };
}

// ---------------------------------------------------------------------
// Доступно для перерозподілу в межах заходу (виправлення до правки №09).
// Кошти заходу — спільний пул: усе отримане на захід і його статті мінус використане з отриманих коштів.
// Стаття з ✓ віддає свою економію (план − факт, мінус уже перерозподілене з неї), але не більше за вільний
// пул; кошти, отримані цільово на незавершені статті (без ✓), лишаються за ними.
// Ключі: 'event:id' (кошти заходу без статті) і 'item:id'.
// ---------------------------------------------------------------------
export type Availability = { available: number; lock?: string };
const fmt = (n: number) => `${Math.round(n).toLocaleString('uk-UA').replace(/\s/g, '\u00a0')} ₴`;
export function eventAvailability(
  eventId: string,
  items: EstimateItem[],
  expenses: Pick<BudgetExpense, 'status' | 'estimate_item_id' | 'amount'>[],
  balances: Map<string, DirBalance>,
): Map<string, Availability> {
  const out = new Map<string, Availability>();
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const bal = (key: string) => balances.get(key) ?? EMPTY_BALANCE;
  const keys = [`event:${eventId}`, ...items.map((i) => `item:${i.id}`)];
  const received = keys.reduce((a, k) => a + bal(k).received, 0);
  const spent = keys.reduce((a, k) => a + bal(k).spent, 0);
  const pool = r2(received - spent);
  const done = doneItems(items);
  const { rows } = estimateRows(items, expenses);
  // Кошти, отримані цільово на незавершені статті (без ✓), лишаються за ними — у межах того, що статті ще потрібно (план − факт)
  const reserved = r2(
    rows.filter((r) => !done.has(r.item.id)).reduce((a, r) => a + Math.min(Math.max(0, bal(`item:${r.item.id}`).balance), Math.max(0, r.plan - r.fact)), 0),
  );
  const free = Math.max(0, r2(pool - reserved));
  const why = () =>
    pool <= 0
      ? `На заході немає невикористаних отриманих коштів: отримано ${fmt(received)}, використано з отриманих ${fmt(spent)}`
      : `Вільні кошти заходу закріплені за статтями без ✓ (${fmt(reserved)})`;
  out.set(`event:${eventId}`, free > 0 ? { available: free } : { available: 0, lock: why() });
  for (const r of rows) {
    const key = `item:${r.item.id}`;
    if (!done.has(r.item.id)) {
      out.set(key, { available: 0, lock: NOT_DONE });
      continue;
    }
    const b = bal(key);
    const economy = r2(Math.max(0, r.plan - r.fact) - b.tout + b.tin);
    if (economy <= 0) {
      out.set(key, { available: 0, lock: b.tout > 0 ? 'Економію статті вже перерозподілено' : 'Економії немає: факт дорівнює плану або більший' });
      continue;
    }
    const available = r2(Math.min(economy, free));
    out.set(key, available > 0 ? { available } : { available: 0, lock: why() });
  }
  return out;
}
