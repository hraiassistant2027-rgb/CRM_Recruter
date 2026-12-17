import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { adExpenses, type BudgetCategory, type BudgetExpense, type BudgetPlan, type BudgetRecurring } from '@/lib/budget';

export const EXPENSE_COLUMNS =
  'id, category_id, title, amount, expense_date, status, vendor, number, legal_entity_id, vacancy_id, project_id, estimate_item_id, recurring_id, comment, approval_note, approved_by, approved_at, file_name, created_by';
export const RECURRING_COLUMNS = 'id, category_id, name, vendor, amount, period, next_date, remind_days, legal_entity_id, is_active, comment, task_id';

type Opt = { id: string; name: string };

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
  const own = ((exp.data ?? []) as BudgetExpense[]).map((e) => ({ ...e, amount: Number(e.amount) }));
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
  }));
  const raw = (items.data ?? []) as { id: string; project_id: string; parent_id: string | null; title: string }[];
  const title = new Map(raw.map((i) => [i.id, i.title]));
  const estimate = raw.map((i) => ({ id: i.id, project_id: i.project_id, name: i.parent_id ? `${title.get(i.parent_id)} → ${i.title}` : i.title }));
  return { vacancies, projects, estimate };
}
