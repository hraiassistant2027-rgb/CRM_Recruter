// Бюджет на підбір: розрахунки план/факт, регулярні платежі, кошторис заходу.
// Реклама вакансій береться з рахунків «Витрат на пошук» (ad_invoices) як оплачені витрати.

export type BudgetStatus = 'planned' | 'pending' | 'approved' | 'paid' | 'rejected';
export type RecurringPeriod = 'month' | 'quarter' | 'half_year' | 'year';

export type BudgetCategory = { id: string; name: string; code: string | null; color: string; sort_order: number; is_active: boolean };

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
};

export type Funding = { id: string; project_id: string; kind: 'income' | 'refund'; amount: number; received_on: string; source: string | null; comment: string | null };

export const BUDGET_STATUSES: BudgetStatus[] = ['planned', 'pending', 'approved', 'paid', 'rejected'];
export const STATUS_LABELS: Record<BudgetStatus, string> = {
  planned: 'Заплановано',
  pending: 'Очікує погодження',
  approved: 'Погоджено',
  paid: 'Оплачено',
  rejected: 'Відхилено',
};
export const STATUS_TONES: Record<BudgetStatus, 'neutral' | 'ok' | 'warn' | 'danger' | 'dark'> = {
  planned: 'neutral',
  pending: 'warn',
  approved: 'dark',
  paid: 'ok',
  rejected: 'danger',
};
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

export type EstimateRow = { item: EstimateItem; level: 0 | 1; plan: number; fact: number; children: number };

// Кошторис заходу: стаття (план = сума підстатей, якщо вони є) і підстатті; факт — оплачені витрати
export function estimateRows(items: EstimateItem[], expenses: Pick<BudgetExpense, 'status' | 'estimate_item_id' | 'amount'>[]): { rows: EstimateRow[]; plan: number; fact: number; unassigned: number } {
  const paid = expenses.filter((e) => e.status === 'paid');
  const factOf = (id: string) => paid.filter((e) => e.estimate_item_id === id).reduce((a, e) => a + e.amount, 0);
  const sort = (a: EstimateItem, b: EstimateItem) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, 'uk');
  const rows: EstimateRow[] = [];
  let plan = 0;
  let fact = 0;
  for (const top of items.filter((i) => !i.parent_id).sort(sort)) {
    const kids = items.filter((i) => i.parent_id === top.id).sort(sort);
    const kidRows = kids.map((k): EstimateRow => ({ item: k, level: 1, plan: k.planned, fact: factOf(k.id), children: 0 }));
    const p = kids.length ? kidRows.reduce((a, r) => a + r.plan, 0) : top.planned;
    const f = factOf(top.id) + kidRows.reduce((a, r) => a + r.fact, 0);
    rows.push({ item: top, level: 0, plan: p, fact: f, children: kids.length }, ...kidRows);
    plan += p;
    fact += f;
  }
  const unassigned = paid.filter((e) => !e.estimate_item_id).reduce((a, e) => a + e.amount, 0);
  return { rows, plan, fact: fact + unassigned, unassigned };
}

export function fundingTotals(funding: Funding[]) {
  const income = funding.filter((f) => f.kind === 'income').reduce((a, f) => a + f.amount, 0);
  const refund = funding.filter((f) => f.kind === 'refund').reduce((a, f) => a + f.amount, 0);
  return { income, refund, net: income - refund };
}

// Частка оплачених витрат, підтверджених документом (чек, рахунок, акт)
export function documentCoverage(expenses: BudgetExpense[]): { total: number; withDoc: number; share: number; missing: number } {
  const paid = expenses.filter((e) => e.status === 'paid' && !e.fromAds);
  const total = paid.reduce((a, e) => a + e.amount, 0);
  const withDoc = paid.filter((e) => e.file_name).reduce((a, e) => a + e.amount, 0);
  return { total, withDoc, share: total ? withDoc / total : 1, missing: paid.filter((e) => !e.file_name).length };
}

export const pct = (n: number) => `${Math.round(n * 100)}%`;
export const shortDate = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
