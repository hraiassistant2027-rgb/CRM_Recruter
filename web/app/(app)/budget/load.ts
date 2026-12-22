import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { adExpenses, availableFor, directionBalances, eventAvailability, type Availability, EMPTY_BALANCE, GENERAL, type BudgetCategory, type Compensation, type DirBalance, type BudgetDocument, type BudgetExpense, type BudgetPlan, type BudgetRecurring, type EstimateItem, type Funding } from '@/lib/budget';

export const EXPENSE_COLUMNS =
  'id, category_id, title, amount, expense_date, status, vendor, number, legal_entity_id, vacancy_id, project_id, estimate_item_id, recurring_id, comment, approval_note, approved_by, approved_at, file_name, mime_type, created_by, created_at, funding_source, approved_amount, compensated_at, paid_by';
export const FUNDING_COLUMNS =
  'id, project_id, estimate_item_id, kind, amount, received_on, source, comment, created_at, recurring_id, expense_id, category_id, transfer_id, recipient, comp_source';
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

// Компенсації співробітникам за витрати з особистих коштів (історія операцій по кожній витраті)
async function loadCompensations(expenses: Pick<BudgetExpense, 'id' | 'funding_source'>[]): Promise<Map<string, Compensation[]>> {
  const map = new Map<string, Compensation[]>();
  const ids = expenses.filter((e) => e.funding_source === 'personal').map((e) => e.id);
  if (!ids.length) return map;
  const supabase = await createClient();
  const q = supabase.from('budget_funding').select('id, expense_id, amount, received_on, recipient, source, comp_source, comment').eq('kind', 'compensation');
  const { data } = await (ids.length <= 200 ? q.in('expense_id', ids) : q.not('expense_id', 'is', null)).order('received_on').limit(20000);
  type Row = { id: string; expense_id: string; amount: number; received_on: string; recipient: string | null; source: string | null; comp_source: Compensation['comp_source']; comment: string | null };
  for (const r of (data ?? []) as Row[]) {
    const list = map.get(r.expense_id) ?? [];
    list.push({ id: r.id, amount: Number(r.amount), date: r.received_on, recipient: r.recipient, source: r.source, comp_source: r.comp_source, comment: r.comment });
    map.set(r.expense_id, list);
  }
  return map;
}
function withComp<T extends BudgetExpense>(e: T, comps: Map<string, Compensation[]>): T {
  if (e.funding_source !== 'personal') return e;
  const list = comps.get(e.id) ?? [];
  return { ...e, compensations: list, compensated: Math.round(list.reduce((a, c) => a + c.amount, 0) * 100) / 100 };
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
    supabase.from('budget_categories').select('id, name, code, color, sort_order, is_active, parent_id').order('sort_order').order('name'),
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
  const [counts, comps] = await Promise.all([docCounts(rawOwn.map((e) => e.id)), loadCompensations(rawOwn)]);
  const own = rawOwn.map((e) => withComp({ ...e, amount: Number(e.amount), approved_amount: e.approved_amount == null ? null : Number(e.approved_amount), doc_count: counts.get(e.id) ?? 0 }, comps));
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
  const [data, opts, people, names2] = await Promise.all([loadBudget(from, to), loadExpenseOptions(), supabase.from('profiles').select('id, full_name'), loadPeople()]);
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
    people: names2,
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
    supabase.from('budget_funding').select(FUNDING_COLUMNS).in('project_id', pid).limit(5000),
    supabase.from('budget_expenses').select(EXPENSE_COLUMNS).in('project_id', pid).order('expense_date').limit(5000),
  ]);
  const it = ((items.data ?? []) as EstimateItem[]).map((i) => ({ ...i, planned: Number(i.planned), quantity: i.quantity == null ? null : Number(i.quantity), unit_price: i.unit_price == null ? null : Number(i.unit_price) }));
  const fu = ((funds.data ?? []) as Funding[]).map((f) => ({ ...f, amount: Number(f.amount) }));
  const rawEx = (exps.data ?? []) as BudgetExpense[];
  const [counts, comps] = await Promise.all([docCounts(rawEx.map((e) => e.id)), loadCompensations(rawEx)]);
  const ex = rawEx.map((e) => withComp({ ...e, amount: Number(e.amount), approved_amount: e.approved_amount == null ? null : Number(e.approved_amount), doc_count: counts.get(e.id) ?? 0 }, comps));
  return list.map((p) => ({
    ...p,
    items: it.filter((i) => i.project_id === p.id),
    funding: fu.filter((f) => f.project_id === p.id),
    expenses: ex.filter((e) => e.project_id === p.id),
  }));
}

// ---------------------------------------------------------------------
// Напрями фінансування (№07): усі напрями з наявних даних, згруповані, із залишками
// ---------------------------------------------------------------------
export type DirOption = { key: string; label: string; group: string; hint?: string; level: number; search: string; balance: DirBalance; available: number; lock?: string; project_id?: string | null };

const ddmmyyyy = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');

// Залишки за напрямами — завжди з усіх записів (не за період), щоб перевірка перед збереженням бачила реальний баланс
export async function loadBalances() {
  const supabase = await createClient();
  const [funds, exps, cats] = await Promise.all([
    supabase.from('budget_funding').select('kind, amount, project_id, estimate_item_id, recurring_id, expense_id, category_id, comp_source').limit(50000),
    supabase.from('budget_expenses').select('id, status, funding_source, amount, project_id, estimate_item_id, recurring_id, category_id').eq('status', 'paid').eq('funding_source', 'received').limit(50000),
    supabase.from('budget_categories').select('id, parent_id'),
  ]);
  const parent = new Map(((cats.data ?? []) as { id: string; parent_id: string | null }[]).map((c) => [c.id, c.parent_id]));
  type F = Parameters<typeof directionBalances>[0][number];
  type E = Parameters<typeof directionBalances>[1][number];
  return directionBalances(
    ((funds.data ?? []) as F[]).map((f) => ({ ...f, amount: Number(f.amount) })),
    ((exps.data ?? []) as E[]).map((e) => ({ ...e, amount: Number(e.amount) })),
    (id) => parent.get(id) ?? null,
  );
}

// Доступно для перерозподілу за всіма напрямами — одна функція і для вікна, і для перевірки на сервері перед записом.
// Заходи і статті — спільний пул коштів заходу (eventAvailability); інші напрями — невикористаний залишок.
export async function loadAvailability(balances?: Map<string, DirBalance>) {
  const supabase = await createClient();
  const [bal, items, exps] = await Promise.all([
    balances ? Promise.resolve(balances) : loadBalances(),
    supabase.from('budget_estimate_items').select('id, project_id, parent_id, title, quantity, unit_price, planned, sort_order, approval').limit(10000),
    supabase.from('budget_expenses').select('status, estimate_item_id, amount, project_id').eq('status', 'paid').not('project_id', 'is', null).limit(50000),
  ]);
  const its = ((items.data ?? []) as EstimateItem[]).map((i) => ({ ...i, planned: Number(i.planned) }));
  const exs = ((exps.data ?? []) as (Pick<BudgetExpense, 'status' | 'estimate_item_id' | 'amount'> & { project_id: string })[]).map((e) => ({ ...e, amount: Number(e.amount) }));
  const map = new Map<string, Availability>();
  for (const pid of new Set(its.map((i) => i.project_id))) {
    for (const [k, v] of eventAvailability(pid, its.filter((i) => i.project_id === pid), exs.filter((e) => e.project_id === pid), bal)) map.set(k, v);
  }
  return {
    bal,
    get: (key: string): Availability => map.get(key) ?? availableFor(key, bal.get(key)?.balance ?? 0, new Set()),
  };
}
export async function loadAvailable(key: string) {
  return (await loadAvailability()).get(key);
}

export async function loadDirections(): Promise<DirOption[]> {
  const supabase = await createClient();
  const [proj, items, rec, cats, exps, balances] = await Promise.all([
    supabase.from('growth_projects').select('id, title, starts_on').order('starts_on', { ascending: false, nullsFirst: false }).limit(500),
    supabase.from('budget_estimate_items').select('id, project_id, parent_id, title, sort_order, approval').order('sort_order').limit(10000),
    supabase.from('budget_recurring').select('id, name, category_id, is_active').order('name').limit(1000),
    supabase.from('budget_categories').select('id, name, parent_id, is_active, sort_order, code').order('sort_order').order('name'),
    supabase.from('budget_expenses').select('id, title, amount, expense_date, project_id').order('expense_date', { ascending: false }).limit(400),
    loadBalances(),
  ]);
  const bal = (key: string) => balances.get(key) ?? EMPTY_BALANCE;
  const avail = await loadAvailability(balances);
  const opt = (key: string, label: string, group: string, level: number, extra: Partial<DirOption> = {}): DirOption => ({
    key, label, group, level, balance: bal(key), ...avail.get(key), search: `${label} ${extra.hint ?? ''} ${group}`.toLowerCase(), ...extra,
  });
  const out: DirOption[] = [opt(GENERAL, 'Загальні витрати', 'Загальні', 0, { hint: 'кошти без прив\u2019язки до напряму' })];
  type Cat = { id: string; name: string; parent_id: string | null; is_active: boolean; code: string | null };
  const catList = (cats.data ?? []) as Cat[];
  const catName = new Map(catList.map((c) => [c.id, c.name]));
  // Заходи з датами і статті кошторису всіх рівнів
  const itemRows = (items.data ?? []) as { id: string; project_id: string; parent_id: string | null; title: string }[];
  for (const p of (proj.data ?? []) as { id: string; title: string; starts_on: string | null }[]) {
    const date = ddmmyyyy(p.starts_on);
    const label = date ? `${p.title} · ${date}` : p.title;
    out.push(opt(`event:${p.id}`, label, 'Заходи', 0, { hint: 'кошти заходу без статті', project_id: p.id }));
    const own = itemRows.filter((i) => i.project_id === p.id);
    for (const top of own.filter((i) => !i.parent_id)) {
      out.push(opt(`item:${top.id}`, top.title, 'Заходи', 1, { hint: p.title, project_id: p.id }));
      for (const sub of own.filter((i) => i.parent_id === top.id)) {
        out.push(opt(`item:${sub.id}`, sub.title, 'Заходи', 2, { hint: `${p.title} → ${top.title}`, project_id: p.id }));
      }
    }
  }
  // Регулярні платежі, згруповані за статтею бюджету (Work.ua, ChatGPT…)
  const recRows = ((rec.data ?? []) as { id: string; name: string; category_id: string; is_active: boolean }[]);
  for (const r of [...recRows].sort((a, b) => (catName.get(a.category_id) ?? '').localeCompare(catName.get(b.category_id) ?? '') || a.name.localeCompare(b.name))) {
    out.push(opt(`recurring:${r.id}`, r.name, `Регулярні платежі · ${catName.get(r.category_id) ?? 'Без статті'}`, 0, { hint: r.is_active ? undefined : 'не активний' }));
  }
  // Статті бюджету і підстатті
  for (const c of catList.filter((x) => !x.parent_id && x.is_active)) {
    out.push(opt(`category:${c.id}`, c.name, 'Статті бюджету', 0));
    for (const k of catList.filter((x) => x.parent_id === c.id && x.is_active)) out.push(opt(`category:${k.id}`, k.name, 'Статті бюджету', 1, { hint: c.name }));
  }
  // Окремі витрати (останні)
  for (const e of (exps.data ?? []) as { id: string; title: string; amount: number; expense_date: string; project_id: string | null }[]) {
    out.push(opt(`expense:${e.id}`, e.title, 'Окремі витрати', 0, { hint: `${ddmmyyyy(e.expense_date)} · ${Number(e.amount).toLocaleString('uk-UA')} грн`, project_id: e.project_id }));
  }
  return out;
}

// Підказки «Кому компенсовано»: користувачі CRM і попередні отримувачі / платники
export async function loadPeople(): Promise<string[]> {
  const supabase = await createClient();
  const [people, rec, paid] = await Promise.all([
    supabase.from('profiles').select('full_name').limit(2000),
    supabase.from('budget_funding').select('recipient').not('recipient', 'is', null).limit(5000),
    supabase.from('budget_expenses').select('paid_by').not('paid_by', 'is', null).limit(5000),
  ]);
  const names = new Set<string>();
  for (const r of (rec.data ?? []) as { recipient: string }[]) names.add(r.recipient.trim());
  for (const r of (paid.data ?? []) as { paid_by: string }[]) names.add(r.paid_by.trim());
  for (const r of (people.data ?? []) as { full_name: string | null }[]) if (r.full_name?.trim()) names.add(r.full_name.trim());
  return [...names].filter(Boolean).sort((a, b) => a.localeCompare(b, 'uk'));
}

// Витрати з особистих коштів, за якими лишився борг (для вибору у вікні компенсації)
export type DebtExpense = { id: string; title: string; date: string; amount: number; compensated: number; debt: number; paid_by: string | null; project_id: string | null };
export async function loadDebts(): Promise<DebtExpense[]> {
  const supabase = await createClient();
  const { data } = await supabase.from('budget_expenses').select('id, title, expense_date, amount, paid_by, project_id, funding_source')
    .eq('funding_source', 'personal').eq('status', 'paid').order('expense_date', { ascending: false }).limit(2000);
  const rows = (data ?? []) as { id: string; title: string; expense_date: string; amount: number; paid_by: string | null; project_id: string | null; funding_source: 'personal' }[];
  const comps = await loadCompensations(rows);
  return rows
    .map((e) => {
      const done = Math.round((comps.get(e.id) ?? []).reduce((a, c) => a + c.amount, 0) * 100) / 100;
      const amount = Number(e.amount);
      return { id: e.id, title: e.title, date: e.expense_date, amount, compensated: done, debt: Math.round((amount - done) * 100) / 100, paid_by: e.paid_by, project_id: e.project_id };
    })
    .filter((e) => e.debt > 0);
}
