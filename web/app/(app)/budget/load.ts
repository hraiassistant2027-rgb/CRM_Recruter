import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { adExpenses, type BudgetCategory, type BudgetDocument, type BudgetExpense, type BudgetPlan, type BudgetRecurring, type EstimateItem, type Funding } from '@/lib/budget';

export const EXPENSE_COLUMNS =
  'id, category_id, title, amount, expense_date, status, vendor, number, legal_entity_id, vacancy_id, project_id, estimate_item_id, recurring_id, comment, approval_note, approved_by, approved_at, file_name, mime_type, created_by, created_at, funding_source, approved_amount, compensated_at';
export const DOCUMENT_COLUMNS = 'id, project_id, estimate_item_id, expense_id, title, doc_type, doc_date, comment, file_name, file_size, mime_type, created_by, created_at';
export const RECURRING_COLUMNS = 'id, category_id, name, vendor, amount, period, next_date, remind_days, legal_entity_id, is_active, comment, task_id';

type Opt = { id: string; name: string };

// Скільки документів прив'язано до кожної витрати (для покриття документами)
async function docCounts(expenseIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!expenseIds.length) return counts;
  const supabase = await createClient();
  const q = supabase.from('budget_documents').select('expense_id');
  const { data } = await (expenseIds.length <= 200 ? q.in('expense_id', expenseIds) : q.not('expense_id', 'is', null)).limit(50000);
  for (const d of (data ?? []) as { expense_id: string }[]) counts.set(d.expense_id, (counts.get(d.expense_id) ?? 0) + 1);
  return counts;
}

// Документи бюджету: заходу (projectIds) або всі за період створення / дати документа
export async function loadDocuments(filter: { projectIds?: string[]; from?: string; to?: string } = {}): Promise<BudgetDocument[]> {
  const supabase = await createClient();
  let q = supabase.from('budget_documents').select(DOCUMENT_COLUMNS).order('created_at', { ascending: false }).limit(5000);
  if (filter.projectIds) q = q.in('project_id', filter.projectIds.length ? filter.projectIds : ['00000000-0000-4000-8000-000000000000']);
  const { data } = await q;
  const list = (data ?? []) as BudgetDocument[];
  if (!filter.from || !filter.to) return list;
  return list.filter((d) => {
    const day = d.doc_date ?? d.created_at.slice(0, 10);
    return day >= filter.from! && day <= filter.to!;
  });
}

// Усе для сторінок бюджету: статті, витрати (разом із рахунками за рекламу), план, регулярні платежі.
// from / to — межі дат витрат і плану (ISO).
export async function loadBudget(from: string, to: string) {
  const supabase = await createClient();
  const [cats, exp, ads, plans, rec, sources, entities] = await Promise.all([
    supabase.from('budget_categories').select('id, name, code, color, sort_order, is_active').order('sort_order').order('name'),
    supabase.from('budget_expenses').select(EXPENSE_COLUMNS).gte('expense_date', from).lte('expense_date', to).order('expense_date', { ascending: false }).limit(20000),
    supabase.from('ad_invoices').select('id, source_id, amount, paid_on, number, legal_entity_id, kind, comment').gte('paid_on', from).lte('paid_on', to).limit(5000),
    supabase.from('budget_plans').select('category_id, month, amount').gte('month', from.slice(0, 8) + '01').lte('month', to).limit(5000),
    supabase.from('budget_recurring').select(RECURRING_COLUMNS).order('next_date').limit(1000),
    supabase.from('sources').select('id, name'),
    supabase.from('legal_entities').select('id, name, is_active').order('sort_order').order('name'),
  ]);
  const categories = (cats.data ?? []) as BudgetCategory[];
  const adsCat = categories.find((c) => c.code === 'ads');
  const srcName = new Map(((sources.data ?? []) as Opt[]).map((s) => [s.id, s.name]));
  const rawOwn = (exp.data ?? []) as BudgetExpense[];
  const counts = await docCounts(rawOwn.map((e) => e.id));
  const own = rawOwn.map((e) => ({ ...e, amount: Number(e.amount), approved_amount: e.approved_amount == null ? null : Number(e.approved_amount), doc_count: counts.get(e.id) ?? 0 }));
  const adRows = adsCat
    ? adExpenses(
        ((ads.data ?? []) as Parameters<typeof adExpenses>[0]).map((i) => ({ ...i, amount: Number(i.amount) })),
        adsCat.id,
        (id) => srcName.get(id) ?? 'Сайт',
      )
    : [];
  return {
    categories,
    expenses: [...own, ...adRows].sort((a, b) => b.expense_date.localeCompare(a.expense_date)),
    plans: ((plans.data ?? []) as BudgetPlan[]).map((p) => ({ ...p, amount: Number(p.amount) })),
    recurring: ((rec.data ?? []) as BudgetRecurring[]).map((r) => ({ ...r, amount: Number(r.amount) })),
    entities: ((entities.data ?? []) as (Opt & { is_active: boolean })[]),
    error: cats.error ?? exp.error ?? plans.error ?? rec.error ?? null,
  };
}

// Варіанти для форми витрати: вакансії, заходи (проєкти участі), статті кошторисів
export async function loadExpenseOptions() {
  const supabase = await createClient();
  const [vac, proj, items] = await Promise.all([
    supabase.from('vacancies').select('id, title, status').neq('status', 'draft').is('deleted_at', null).order('opened_at', { ascending: false }).limit(2000),
    supabase.from('growth_projects').select('id, title, starts_on').order('starts_on', { ascending: false, nullsFirst: false }).limit(500),
    supabase.from('budget_estimate_items').select('id, project_id, parent_id, title').order('sort_order').limit(5000),
  ]);
  const vacancies = ((vac.data ?? []) as { id: string; title: string; status: string }[]).map((v) => ({
    id: v.id,
    name: v.status === 'open' ? v.title : `${v.title} (закрита)`,
  }));
  const projects = ((proj.data ?? []) as { id: string; title: string; starts_on: string | null }[]).map((p) => ({
    id: p.id,
    name: p.starts_on ? `${p.title} · ${p.starts_on.slice(8, 10)}.${p.starts_on.slice(5, 7)}.${p.starts_on.slice(0, 4)}` : p.title,
    title: p.title,
  }));
  const raw = (items.data ?? []) as { id: string; project_id: string; parent_id: string | null; title: string }[];
  const title = new Map(raw.map((i) => [i.id, i.title]));
  const estimate = raw.map((i) => ({ id: i.id, project_id: i.project_id, name: i.parent_id ? `${title.get(i.parent_id)} → ${i.title}` : i.title }));
  return { vacancies, projects, estimate };
}

// Сторінка бюджету з діалогом витрати: дані, варіанти для форми, імена для підписів
export async function loadHub(from: string, to: string) {
  const supabase = await createClient();
  const [data, opts, people] = await Promise.all([loadBudget(from, to), loadExpenseOptions(), supabase.from('profiles').select('id, full_name')]);
  const names: Record<string, string> = {};
  for (const c of data.categories) names[c.id] = c.name;
  for (const v of opts.vacancies) names[v.id] = v.name;
  for (const p of opts.projects) names[p.id] = p.title;
  for (const e of data.entities) names[e.id] = e.name;
  for (const p of (people.data ?? []) as { id: string; full_name: string | null }[]) names[p.id] = p.full_name ?? '';
  const options = {
    categories: data.categories.filter((c) => c.is_active && c.code !== 'ads').map((c) => ({ id: c.id, name: c.name })),
    entities: data.entities.filter((e) => e.is_active).map((e) => ({ id: e.id, name: e.name })),
    vacancies: opts.vacancies,
    projects: opts.projects.map((p) => ({ id: p.id, name: p.name })),
    estimate: opts.estimate,
  };
  return { data, options, names, projects: opts.projects };
}

export type EventFinance = {
  id: string;
  title: string;
  starts_on: string | null;
  ends_on: string | null;
  finance_label: string | null;
  cover_path: string | null;
  items: EstimateItem[];
  funding: Funding[];
  expenses: BudgetExpense[];
};

// Заходи (проєкти участі) з кошторисом, фінансуванням і витратами. ids — лише ці заходи.
export async function loadEvents(ids?: string[]): Promise<EventFinance[]> {
  const supabase = await createClient();
  let q = supabase.from('growth_projects').select('id, title, starts_on, ends_on, finance_label, cover_path').order('starts_on', { ascending: false, nullsFirst: false }).limit(300);
  if (ids) q = q.in('id', ids.length ? ids : ['00000000-0000-4000-8000-000000000000']);
  const { data: projects } = await q;
  const list = (projects ?? []) as Omit<EventFinance, 'items' | 'funding' | 'expenses'>[];
  const pid = list.map((p) => p.id);
  if (!pid.length) return [];
  const [items, funds, exps] = await Promise.all([
    supabase.from('budget_estimate_items').select('id, project_id, parent_id, title, quantity, unit_price, planned, sort_order, approval').in('project_id', pid).limit(5000),
    supabase.from('budget_funding').select('id, project_id, estimate_item_id, kind, amount, received_on, source, comment, created_at').in('project_id', pid).limit(5000),
    supabase.from('budget_expenses').select(EXPENSE_COLUMNS).in('project_id', pid).order('expense_date').limit(5000),
  ]);
  const it = ((items.data ?? []) as EstimateItem[]).map((i) => ({ ...i, planned: Number(i.planned), quantity: i.quantity == null ? null : Number(i.quantity), unit_price: i.unit_price == null ? null : Number(i.unit_price) }));
  const fu = ((funds.data ?? []) as Funding[]).map((f) => ({ ...f, amount: Number(f.amount) }));
  const rawEx = (exps.data ?? []) as BudgetExpense[];
  const counts = await docCounts(rawEx.map((e) => e.id));
  const ex = rawEx.map((e) => ({ ...e, amount: Number(e.amount), approved_amount: e.approved_amount == null ? null : Number(e.approved_amount), doc_count: counts.get(e.id) ?? 0 }));
  return list.map((p) => ({
    ...p,
    items: it.filter((i) => i.project_id === p.id),
    funding: fu.filter((f) => f.project_id === p.id),
    expenses: ex.filter((e) => e.project_id === p.id),
  }));
}
