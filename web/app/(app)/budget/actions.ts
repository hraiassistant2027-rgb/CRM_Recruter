'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireSession } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;
import { createAdminClient } from '@/lib/supabase/admin';
import { translateError } from '@/lib/errors';
import { firstIssue, uuidSchema } from '@/lib/validation';
import { kyivToDate } from '@/lib/time';
import { addDays, kyivToday } from '@/lib/vacancy-report';
import { MATERIAL_MAX_BYTES, materialMime, storageName } from '@/lib/learning';
import { money } from '@/lib/ad-costs';
import { BUDGET_STATUSES, dirColumns, DOC_TYPES, nextDate, parseAmount, PERIOD_LABELS, type RecurringPeriod } from '@/lib/budget';
import type { FormState } from '@/lib/form-state';
import { loadAvailable, loadBalances } from './load';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Вкажіть дату');
const blank = (v: unknown) => (v == null ? '' : v);
const optId = z.preprocess(blank, z.union([uuidSchema, z.literal('')])).transform((v) => v || null);
const optText = (max: number) => z.preprocess(blank, z.string().trim().max(max)).transform((v) => v || null);
const amount = z.preprocess(
  (v) => (typeof v === 'string' ? v.replace(/\s/g, '').replace(',', '.') : v),
  z.coerce.number({ message: 'Вкажіть суму' }).positive('Сума має бути більше нуля').max(100_000_000, 'Завелика сума'),
);
const round = (n: number) => Math.round(n * 100) / 100;
// Сума з копійками: «1 234,50 грн»
const hrn = (n: number) => `${round(n).toLocaleString('uk-UA', { maximumFractionDigits: 2 }).replace(/\s/g, '\u00a0')} грн`;

async function guard() {
  const session = await requireSession();
  if (!can(session.permissions, 'budget.manage')) return null;
  return session;
}
const DENIED = { error: 'Недостатньо прав для цієї дії' };

function refresh(extra?: string) {
  revalidatePath('/budget', 'layout');
  if (extra) revalidatePath(extra);
}

// Помилки бази → зрозумілий текст (наші тригери вже пишуть українською)
function dbError(error: { code?: string; message: string }) {
  if (error.code === '42501' && /погодж/i.test(error.message)) return error.message;
  return translateError(error);
}

// ---------------------------------------------------------------------
// Витрати
// ---------------------------------------------------------------------
const expenseSchema = z.object({
  id: z.union([uuidSchema, z.literal('')]).optional(),
  category_id: uuidSchema,
  title: z.string().trim().min(2, 'Вкажіть, за що витрата').max(300),
  amount,
  expense_date: date,
  status: z.enum(BUDGET_STATUSES as [string, ...string[]]),
  vendor: optText(200),
  number: optText(100),
  legal_entity_id: optId,
  vacancy_id: optId,
  project_id: optId,
  estimate_item_id: optId,
  funding_source: z.preprocess((v) => v || 'direct', z.enum(['direct', 'received', 'personal'])),
  paid_by: optText(200),
  comment: optText(1000),
});

async function uploadFile(file: File, folder: string) {
  if (file.size > MATERIAL_MAX_BYTES) return { error: 'Файл більший за 20 МБ' };
  const mime = materialMime(file.name);
  if (!mime || mime.includes('powerpoint') || mime.includes('presentation')) {
    return { error: 'Такий тип файлу не підтримується. Можна PDF, Word, Excel, фото (JPG, PNG), TXT, CSV або ZIP.' };
  }
  const path = `${folder}/${crypto.randomUUID()}-${storageName(file.name)}`;
  const { error } = await createAdminClient().storage.from('budget').upload(path, Buffer.from(await file.arrayBuffer()), { contentType: mime, upsert: false });
  if (error) {
    console.error('budget file upload', error.message);
    return { error: 'Не вдалося зберегти файл. Спробуйте ще раз.' };
  }
  return { file: { file_path: path, file_name: file.name.slice(0, 300), file_size: file.size, mime_type: mime } };
}

export async function saveExpense(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await guard();
  if (!session) return DENIED;
  if (!form.get('category_id')) return { error: 'Оберіть статтю бюджету' };
  const parsed = expenseSchema.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { id, ...v } = parsed.data;
  const supabase = await createClient();
  type Old = { status: string; file_path: string | null };
  const old: Old | null = id
    ? ((await supabase.from('budget_expenses').select('status, file_path').eq('id', id).maybeSingle<Old>()).data ?? null)
    : null;
  if (id && !old) return { error: 'Витрату не знайдено' };
  if ((v.status === 'approved' || v.status === 'rejected' || v.status === 'rework') && v.status !== old?.status && !can(session.permissions, 'budget.approve')) {
    return { error: 'Погоджувати, відхиляти і повертати на доопрацювання може лише керівник з правом погодження' };
  }
  const row: Record<string, unknown> = { ...v, amount: round(v.amount), project_id: v.estimate_item_id ? null : v.project_id, paid_by: v.funding_source === 'personal' ? v.paid_by : null };
  const file = form.get('file');
  let newPath: string | null = null;
  if (file instanceof File && file.size > 0) {
    const up = await uploadFile(file, id ?? 'new');
    if ('error' in up) return { error: up.error };
    Object.assign(row, up.file);
    newPath = up.file.file_path;
  }
  const { error } = id ? await supabase.from('budget_expenses').update(row).eq('id', id) : await supabase.from('budget_expenses').insert(row);
  if (error) {
    if (newPath) await createAdminClient().storage.from('budget').remove([newPath]);
    return { error: dbError(error) };
  }
  if (newPath && old?.file_path) await createAdminClient().storage.from('budget').remove([old.file_path]);
  refresh();
  return { ok: id ? 'Витрату збережено' : 'Витрату додано' };
}

const decisionSchema = z.object({
  id: uuidSchema,
  status: z.enum(['pending', 'approved', 'rework', 'rejected', 'paid']),
  approval_note: optText(1000),
  approved_amount: z
    .preprocess((v) => (v == null ? '' : typeof v === 'string' ? v.replace(/\s/g, '').replace(',', '.') : v), z.union([z.literal(''), z.coerce.number({ message: 'Погоджена сума — число' }).min(0, 'Погоджена сума — число').max(100_000_000, 'Завелика сума')]))
    .transform((v) => (v === '' ? null : v)),
  expense_date: z.preprocess(blank, z.union([date, z.literal('')])).transform((v) => v || null),
});

// Форма погодження: погодити (з погодженою сумою), на доопрацювання, відхилити; «оплачено»; повернути на погодження
export async function decideExpense(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await guard();
  if (!session) return DENIED;
  const parsed = decisionSchema.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const decision = v.status === 'approved' || v.status === 'rejected' || v.status === 'rework';
  if (decision && !can(session.permissions, 'budget.approve')) {
    return { error: 'Погоджувати, відхиляти і повертати на доопрацювання може лише керівник з правом погодження' };
  }
  if ((v.status === 'rejected' || v.status === 'rework') && !v.approval_note) return { error: 'Напишіть коментар: чому відхилено або що доопрацювати' };
  const row: Record<string, unknown> = { status: v.status };
  if (v.approval_note !== null) row.approval_note = v.approval_note;
  if (v.status === 'approved') row.approved_amount = v.approved_amount == null ? null : round(v.approved_amount);
  if (v.status === 'paid' && v.expense_date) row.expense_date = v.expense_date;
  const supabase = await createClient();
  const { data, error } = await supabase.from('budget_expenses').update(row).eq('id', v.id).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return DENIED;
  refresh();
  const labels = { pending: 'Надіслано на погодження', approved: 'Погоджено', rework: 'Повернуто на доопрацювання', rejected: 'Відхилено', paid: 'Позначено оплаченим' };
  return { ok: labels[v.status] };
}

export async function deleteExpense(id: string): Promise<FormState> {
  if (!(await guard())) return DENIED;
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('budget_expenses').delete().eq('id', id).select('file_path');
  if (error) return { error: dbError(error) };
  if (!data?.length) return DENIED;
  const path = (data[0] as { file_path: string | null }).file_path;
  if (path) await createAdminClient().storage.from('budget').remove([path]);
  refresh();
  return { ok: 'Витрату видалено' };
}

export async function removeExpenseFile(id: string): Promise<FormState> {
  if (!(await guard())) return DENIED;
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data: cur } = await supabase.from('budget_expenses').select('file_path').eq('id', id).maybeSingle<{ file_path: string | null }>();
  if (!cur) return DENIED;
  const { error } = await supabase.from('budget_expenses').update({ file_path: null, file_name: null, file_size: null, mime_type: null }).eq('id', id);
  if (error) return { error: dbError(error) };
  if (cur.file_path) await createAdminClient().storage.from('budget').remove([cur.file_path]);
  refresh();
  return { ok: 'Документ прибрано' };
}

// ---------------------------------------------------------------------
// План бюджету: сітка «стаття × місяць» на рік
// ---------------------------------------------------------------------
export async function savePlan(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  const year = Number(form.get('year'));
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return { error: 'Невірний рік' };
  const upserts: { category_id: string; month: string; amount: number }[] = [];
  const removals: { category_id: string; month: string }[] = [];
  for (const [k, raw] of form.entries()) {
    const m = /^p_([0-9a-f-]{36})_(\d{1,2})$/.exec(k);
    if (!m || typeof raw !== 'string') continue;
    const month = `${year}-${String(Number(m[2])).padStart(2, '0')}-01`;
    const s = raw.replace(/\s/g, '').replace(',', '.');
    if (!s) {
      removals.push({ category_id: m[1], month });
      continue;
    }
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0 || n > 100_000_000) return { error: `Невірна сума: «${raw}»` };
    upserts.push({ category_id: m[1], month, amount: round(n) });
  }
  const supabase = await createClient();
  if (upserts.length) {
    const { data: ws } = await supabase.rpc('my_workspaces');
    const current = ((ws ?? []) as { id: string; is_current: boolean }[]).find((w) => w.is_current)?.id;
    if (!current) return { error: 'Не вдалося визначити простір' };
    const { error } = await supabase
      .from('budget_plans')
      .upsert(upserts.map((u) => ({ ...u, workspace_id: current })), { onConflict: 'workspace_id,category_id,month' });
    if (error) return { error: dbError(error) };
  }
  for (const r of removals) {
    const { error } = await supabase.from('budget_plans').delete().eq('category_id', r.category_id).eq('month', r.month);
    if (error) return { error: dbError(error) };
  }
  refresh('/budget/plan');
  return { ok: 'План збережено' };
}

// ---------------------------------------------------------------------
// Регулярні платежі
// ---------------------------------------------------------------------
const recurringSchema = z.object({
  id: z.union([uuidSchema, z.literal('')]).optional(),
  category_id: uuidSchema,
  name: z.string().trim().min(2, 'Вкажіть назву сервісу').max(200),
  vendor: optText(200),
  amount,
  period: z.enum(['month', 'quarter', 'half_year', 'year']),
  next_date: date,
  remind_days: z.coerce.number().int().min(0, 'Від 0 до 60 днів').max(60, 'Від 0 до 60 днів'),
  legal_entity_id: optId,
  comment: optText(1000),
  is_active: z.preprocess((v) => v === 'on' || v === 'true', z.boolean()),
});

// Нагадування про оплату в «Моїх задачах» того, хто веде платіж
async function syncReminder(
  supabase: SupabaseServerClient,
  r: { id: string; name: string; amount: number; next_date: string; remind_days: number; is_active: boolean; task_id: string | null },
) {
  if (r.task_id) await supabase.from('recruiter_tasks').delete().eq('id', r.task_id).is('done_at', null);
  let taskId: string | null = null;
  if (r.is_active) {
    const remindOn = addDays(r.next_date, -r.remind_days);
    const remindAt = kyivToDate(remindOn < kyivToday() ? kyivToday() : remindOn, '09:00');
    const { data } = await supabase
      .from('recruiter_tasks')
      .insert({
        body: `Оплатити «${r.name}» — ${money(r.amount)} до ${r.next_date.slice(8, 10)}.${r.next_date.slice(5, 7)}. Після оплати натисніть «Оплачено» в «Регулярних платежах».`,
        due_date: r.next_date,
        remind_at: remindAt && remindAt.getTime() > Date.now() - 60_000 ? remindAt.toISOString() : null,
      })
      .select('id')
      .maybeSingle<{ id: string }>();
    taskId = data?.id ?? null;
  }
  await supabase.from('budget_recurring').update({ task_id: taskId }).eq('id', r.id);
  revalidatePath('/tasks');
  revalidatePath('/calendar');
}

export async function saveRecurring(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  if (!form.get('category_id')) return { error: 'Оберіть статтю бюджету' };
  const parsed = recurringSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { id, ...v } = parsed.data;
  const row = { ...v, amount: round(v.amount) };
  const supabase = await createClient();
  const res = id
    ? await supabase.from('budget_recurring').update(row).eq('id', id).select('id, task_id').maybeSingle<{ id: string; task_id: string | null }>()
    : await supabase.from('budget_recurring').insert(row).select('id, task_id').maybeSingle<{ id: string; task_id: string | null }>();
  if (res.error) return { error: dbError(res.error) };
  if (!res.data) return DENIED;
  await syncReminder(supabase, { ...row, id: res.data.id, task_id: res.data.task_id });
  refresh();
  return { ok: id ? 'Платіж збережено' : `Платіж додано. Нагадування за ${v.remind_days} дн. буде в «Моїх задачах».` };
}

export async function deleteRecurring(id: string): Promise<FormState> {
  if (!(await guard())) return DENIED;
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('budget_recurring').delete().eq('id', id).select('task_id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return DENIED;
  const task = (data[0] as { task_id: string | null }).task_id;
  if (task) await supabase.from('recruiter_tasks').delete().eq('id', task).is('done_at', null);
  refresh('/tasks');
  return { ok: 'Платіж видалено' };
}

// «Оплачено»: витрата в реєстр (оплачена), дата наступної оплати — на період уперед
export async function payRecurring(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  const id = uuidSchema.safeParse(form.get('id'));
  const paidOn = date.safeParse(form.get('paid_on'));
  if (!id.success) return { error: 'Невірні дані' };
  if (!paidOn.success) return { error: 'Вкажіть дату оплати' };
  const amt = amount.safeParse(form.get('amount'));
  if (!amt.success) return { error: firstIssue(amt.error) };
  const supabase = await createClient();
  const { data: r } = await supabase
    .from('budget_recurring')
    .select('id, category_id, name, vendor, amount, period, next_date, remind_days, legal_entity_id, is_active, task_id')
    .eq('id', id.data)
    .maybeSingle<{ id: string; category_id: string; name: string; vendor: string | null; amount: number; period: RecurringPeriod; next_date: string; remind_days: number; legal_entity_id: string | null; is_active: boolean; task_id: string | null }>();
  if (!r) return { error: 'Платіж не знайдено' };
  const { error } = await supabase.from('budget_expenses').insert({
    category_id: r.category_id,
    title: `${r.name} · ${PERIOD_LABELS[r.period].toLowerCase()}`,
    amount: round(amt.data),
    expense_date: paidOn.data,
    status: 'paid',
    vendor: r.vendor,
    legal_entity_id: r.legal_entity_id,
    recurring_id: r.id,
  });
  if (error) return { error: dbError(error) };
  const next = nextDate(r.next_date, r.period);
  await supabase.from('budget_recurring').update({ next_date: next, amount: round(amt.data) }).eq('id', r.id);
  if (r.task_id) await supabase.from('recruiter_tasks').update({ done_at: new Date().toISOString() }).eq('id', r.task_id);
  await syncReminder(supabase, { ...r, amount: round(amt.data), next_date: next, task_id: null });
  refresh();
  return { ok: `Оплату записано. Наступна — ${next.slice(8, 10)}.${next.slice(5, 7)}.${next.slice(0, 4)}` };
}

// ---------------------------------------------------------------------
// Кошторис заходу і транші
// ---------------------------------------------------------------------
// Необов'язкове число з поля форми: порожньо → ''; «1 500,50» → 1500.5
const optNumber = (max: number, message: string, positive = false) =>
  z.preprocess(
    (v) => (v == null ? '' : typeof v === 'string' ? v.replace(/\s/g, '').replace(',', '.') : v),
    z.union([z.literal(''), z.coerce.number({ message }).refine((n) => Number.isFinite(n) && (positive ? n > 0 : n >= 0) && n <= max, { message })]),
  );

const itemSchema = z.object({
  id: z.union([uuidSchema, z.literal('')]).optional(),
  project_id: uuidSchema,
  parent_id: optId,
  title: z.string().trim().min(1, 'Вкажіть назву статті').max(300),
  quantity: optNumber(1_000_000, 'Кількість — число більше нуля', true),
  unit_price: optNumber(100_000_000, 'Ціна — число'),
  planned: optNumber(100_000_000, 'План — сума в гривнях'),
});

export async function saveEstimateItem(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  const parsed = itemSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { id, ...v } = parsed.data;
  const qty = v.quantity === '' ? null : v.quantity;
  const price = v.unit_price === '' ? null : round(v.unit_price);
  const row = {
    project_id: v.project_id,
    parent_id: v.parent_id,
    title: v.title,
    quantity: qty,
    unit_price: price,
    planned: qty != null && price != null ? round(qty * price) : v.planned === '' ? 0 : round(v.planned),
  };
  const supabase = await createClient();
  if (!id) {
    const { count } = await supabase.from('budget_estimate_items').select('id', { count: 'exact', head: true }).eq('project_id', v.project_id);
    Object.assign(row, { sort_order: (count ?? 0) + 1 });
  }
  const { error } = id ? await supabase.from('budget_estimate_items').update(row).eq('id', id) : await supabase.from('budget_estimate_items').insert(row);
  if (error) return { error: dbError(error) };
  refresh(`/growth-projects/${v.project_id}`);
  return { ok: id ? 'Статтю збережено' : 'Статтю додано' };
}

export async function deleteEstimateItem(id: string, projectId: string): Promise<FormState> {
  if (!(await guard())) return DENIED;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(projectId).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('budget_estimate_items').delete().eq('id', id).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return DENIED;
  refresh(`/growth-projects/${projectId}`);
  return { ok: 'Статтю видалено' };
}

const dirKey = z.preprocess(blank, z.string().max(60)).transform((v) => v || null);
const fundingSchema = z.object({
  kind: z.enum(['income', 'refund', 'transfer']),
  project_id: optId,
  estimate_item_id: optId,
  dir: dirKey,
  to_dir: dirKey,
  amount,
  received_on: date,
  source: optText(200),
  comment: optText(1000),
});
const FUNDING_OK = { income: 'Надходження записано', refund: 'Повернення записано', transfer: 'Перерозподіл записано' };

// Надходження / повернення на напрям (захід, стаття кошторису, регулярний платіж, витрата, стаття бюджету або «Загальні витрати»).
// Перерозподіл — одна операція з одним номером: мінус з одного напряму і плюс на інший одним записом у базу.
// Загальна сума отриманих коштів не змінюється; витрат, надходжень, факту і оплат перерозподіл не створює.
export async function saveFunding(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  const parsed = fundingSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { dir, to_dir, ...v } = parsed.data;
  const base = { kind: v.kind, amount: round(v.amount), received_on: v.received_on, source: v.source, comment: v.comment };
  const supabase = await createClient();
  const from = dir ? dirColumns(dir) : { project_id: v.project_id, estimate_item_id: v.estimate_item_id, recurring_id: null, expense_id: null, category_id: null };
  if (!from) return { error: 'Оберіть напрям' };
  let rows: Record<string, unknown>[];
  if (v.kind === 'transfer') {
    const to = to_dir ? dirColumns(to_dir) : null;
    if (!dir) return { error: 'Оберіть напрям, з якого перерозподілити' };
    if (!to) return { error: 'Оберіть напрям, на який перерозподілити' };
    if (dir === to_dir) return { error: 'Не можна перерозподілити кошти на той самий напрям' };
    // Перевірка залишку безпосередньо перед збереженням
    const { available, lock } = await loadAvailable(dir);
    if (lock) return { error: lock };
    if (base.amount > available) return { error: available > 0 ? `Сума більша за доступний для перерозподілу залишок (${hrn(available)})` : 'На цьому напрямі немає невикористаних отриманих коштів' };
    const transfer_id = crypto.randomUUID();
    rows = [
      { ...base, ...from, amount: -base.amount, transfer_id },
      { ...base, ...to, transfer_id },
    ];
  } else rows = [{ ...base, ...from }];
  const { error } = await supabase.from('budget_funding').insert(rows);
  if (error) return { error: dbError(error) };
  refresh(from.project_id ? `/growth-projects/${from.project_id}` : undefined);
  return { ok: FUNDING_OK[v.kind] };
}

// Видалення запису руху коштів; перерозподіл видаляється цілою операцією (обидві половини)
export async function deleteFunding(id: string, projectId: string): Promise<FormState> {
  if (!(await guard())) return DENIED;
  if (!uuidSchema.safeParse(id).success || (projectId && !uuidSchema.safeParse(projectId).success)) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data: row } = await supabase.from('budget_funding').select('id, transfer_id').eq('id', id).maybeSingle<{ id: string; transfer_id: string | null }>();
  if (!row) return DENIED;
  const q = supabase.from('budget_funding').delete();
  const { data, error } = await (row.transfer_id ? q.eq('transfer_id', row.transfer_id) : q.eq('id', id)).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return DENIED;
  refresh(projectId ? `/growth-projects/${projectId}` : undefined);
  return { ok: row.transfer_id ? 'Перерозподіл скасовано' : 'Запис видалено' };
}

// Новий напрям (№07): стаття або підстаття в наявному довіднику «Статті бюджету на підбір».
// Не створює жодної витрати чи фінансового запису. Якщо такий напрям уже є — пропонуємо обрати його.
export type DirectionResult = { error?: string; key?: string; label?: string; duplicate?: { key: string; label: string } };
const directionSchema = z.object({
  name: z.string().trim().min(2, 'Вкажіть назву напряму').max(100, 'Назва — до 100 символів'),
  parent_id: optId,
  comment: optText(500),
});
export async function createDirection(input: { name: string; parent_id?: string; comment?: string }): Promise<DirectionResult> {
  if (!(await guard())) return DENIED;
  const parsed = directionSchema.safeParse(input);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { data: same } = await supabase.from('budget_categories').select('id, name, is_active').ilike('name', v.name.replace(/[%_\\]/g, (c) => `\\${c}`)).limit(1);
  const dup = (same ?? [])[0] as { id: string; name: string; is_active: boolean } | undefined;
  if (dup) {
    if (!dup.is_active) return { error: `Напрям «${dup.name}» уже є в довіднику, але вимкнений. Увімкніть його в Налаштуваннях → Довідники.` };
    return { duplicate: { key: `category:${dup.id}`, label: dup.name } };
  }
  const { data, error } = await supabase.from('budget_categories').insert({ name: v.name, parent_id: v.parent_id, comment: v.comment }).select('id, name').single<{ id: string; name: string }>();
  if (error) return { error: dbError(error) };
  refresh();
  revalidatePath('/settings/dictionaries');
  return { key: `category:${data.id}`, label: data.name };
}

// Компенсація співробітнику особистих витрат (№08): окрема операція, прив'язана до витрати.
// Факт витрати не змінюється. З отриманих коштів — зменшує залишок напряму; напряму від компанії — лише борг.
const compensationSchema = z.object({
  recipient: z.string().trim().min(2, 'Вкажіть, кому компенсовано').max(200),
  dir: z.string().min(1, 'Оберіть напрям'),
  expense_id: z.preprocess(blank, uuidSchema.or(z.literal(''))).refine((v) => !!v, 'Оберіть витрату, за яку компенсуєте'),
  amount,
  received_on: date,
  source: optText(200),
  comp_source: z.enum(['direct', 'received'], { message: 'Оберіть джерело коштів для компенсації' }),
  comment: optText(1000),
  set_payer: z.preprocess(blank, z.string()).optional(),
});
export async function saveCompensation(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  const parsed = compensationSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { dir, set_payer, ...v } = parsed.data;
  const cols = dirColumns(dir);
  if (!cols || cols.expense_id) return { error: 'Оберіть напрям' };
  const supabase = await createClient();
  type Exp = { id: string; title: string; amount: number; funding_source: string; status: string; paid_by: string | null };
  const { data: exp } = await supabase.from('budget_expenses').select('id, title, amount, funding_source, status, paid_by').eq('id', v.expense_id).maybeSingle<Exp>();
  if (!exp) return { error: 'Витрату не знайдено' };
  if (exp.funding_source !== 'personal') return { error: 'Компенсувати можна лише витрату, оплачену особистими коштами співробітника' };
  const { data: done } = await supabase.from('budget_funding').select('amount').eq('kind', 'compensation').eq('expense_id', exp.id);
  const debt = round(Number(exp.amount) - ((done ?? []) as { amount: number }[]).reduce((a, r) => a + Number(r.amount), 0));
  if (debt <= 0) return { error: 'Цю витрату вже повністю компенсовано' };
  if (round(v.amount) > debt) return { error: `Сума більша за залишок заборгованості (${hrn(debt)})` };
  if (v.comp_source === 'received') {
    const available = (await loadBalances()).get(dir)?.balance ?? 0;
    if (round(v.amount) > available) return { error: available > 0 ? `На напрямі лише ${hrn(available)} отриманих коштів. Оберіть інший напрям або джерело «Компанія напряму».` : 'На цьому напрямі немає отриманих коштів. Оберіть інший напрям або джерело «Компанія напряму».' };
  }
  const { error } = await supabase.from('budget_funding').insert({ ...cols, ...v, kind: 'compensation', amount: round(v.amount), expense_id: exp.id });
  if (error) return { error: dbError(error) };
  // Старі витрати без платника: платника вказано вручну у вікні компенсації
  if (!exp.paid_by && set_payer === '1') await supabase.from('budget_expenses').update({ paid_by: v.recipient }).eq('id', exp.id).is('paid_by', null);
  refresh(cols.project_id ? `/growth-projects/${cols.project_id}` : undefined);
  const left = round(debt - v.amount);
  return { ok: left > 0 ? `Компенсацію записано. Залишок боргу: ${hrn(left)}` : 'Компенсацію записано. Витрату повністю компенсовано' };
}

// ---------------------------------------------------------------------
// Івенти: новий захід з бюджету, підпис обкладинки фінансового кабінету
// ---------------------------------------------------------------------
const eventSchema = z.object({
  title: z.string().trim().min(3, 'Назва заходу — від 3 символів').max(300),
  starts_on: date,
  planned: optNumber(100_000_000, 'План — сума в гривнях'),
  finance_label: optText(40),
});

export async function createEvent(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  const parsed = eventSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('growth_projects')
    .insert({ title: v.title, starts_on: v.starts_on, finance_label: v.finance_label })
    .select('id')
    .maybeSingle<{ id: string }>();
  if (error || !data) return { error: error ? dbError(error) : 'Не вдалося створити захід' };
  if (v.planned !== '' && v.planned > 0) {
    const { error: e2 } = await supabase.from('budget_estimate_items').insert({ project_id: data.id, title: 'Організація заходу', planned: round(v.planned), sort_order: 1 });
    if (e2) return { error: dbError(e2) };
  }
  refresh('/growth-projects');
  redirect(`/budget/events/${data.id}`);
}

export async function saveEventLabel(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  const id = uuidSchema.safeParse(form.get('id'));
  const label = optText(40).safeParse(form.get('finance_label'));
  if (!id.success || !label.success) return { error: 'Підпис — до 40 символів' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('growth_projects').update({ finance_label: label.data }).eq('id', id.data).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return { error: 'Змінити підпис може автор заходу або адміністратор' };
  refresh();
  return { ok: 'Підпис збережено' };
}

// ---------------------------------------------------------------------
// Архів звітів
// ---------------------------------------------------------------------
const reportSchema = z.object({
  title: z.string().trim().min(2, 'Вкажіть назву звіту').max(200),
  kind: z.string().trim().max(40),
  params: z.string().max(4000),
  snapshot: z.preprocess(blank, z.string().max(2_000_000)).transform((v) => v || null),
});

export async function archiveReport(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  const parsed = reportSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  let params: Record<string, unknown>;
  const snapshot = parsed.data.snapshot ? sanitizeSnapshot(parsed.data.snapshot) : null;
  try {
    params = JSON.parse(parsed.data.params);
  } catch {
    return { error: 'Невірні параметри звіту' };
  }
  const supabase = await createClient();
  const { count } = await supabase.from('budget_reports').select('id', { count: 'exact', head: true }).eq('title', parsed.data.title);
  const version = (count ?? 0) + 1;
  const { error } = await supabase.from('budget_reports').insert({ title: parsed.data.title, kind: parsed.data.kind || 'custom', params, version, snapshot });
  if (error) return { error: dbError(error) };
  refresh();
  return { ok: `Збережено в архів · версія ${version}` };
}

// Знімок звіту: лише дозволені теги й атрибути (таблиці, текст, діаграми), без скриптів і подій
const SNAP_TAGS = new Set(['div', 'span', 'section', 'header', 'footer', 'h1', 'h2', 'h3', 'h4', 'p', 'b', 'i', 'strong', 'em', 'small', 'br', 'hr', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'img', 'svg', 'g', 'rect', 'text', 'line', 'path', 'circle']);
const SNAP_ATTRS = new Set(['class', 'id', 'style', 'colspan', 'rowspan', 'alt', 'src', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'd', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'viewbox', 'text-anchor', 'font-size', 'font-weight', 'preserveaspectratio']);
function sanitizeSnapshot(html: string): string {
  return html
    .replace(/<(script|style|iframe|object|embed|template|noscript|textarea)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (all, tag: string, rest: string) => {
      const t = tag.toLowerCase();
      if (!SNAP_TAGS.has(t)) return '';
      if (all.startsWith('</')) return `</${t}>`;
      const attrs: string[] = [];
      for (const m of rest.matchAll(/([a-zA-Z][a-zA-Z0-9:-]*)\s*=\s*("[^"]*"|'[^']*')/g)) {
        const name = m[1].toLowerCase();
        const value = m[2].slice(1, -1);
        if (!SNAP_ATTRS.has(name)) continue;
        if (name === 'style' && /url\s*\(|expression|javascript:|@import/i.test(value)) continue;
        if (name === 'src' && !/^\/api\/budget-(file|doc)\/[0-9a-f-]{36}(\?inline=1)?$/i.test(value)) continue;
        attrs.push(`${name}="${value.replace(/"/g, '&quot;')}"`);
      }
      return `<${t}${attrs.length ? ' ' + attrs.join(' ') : ''}${/\/\s*$/.test(rest) ? ' /' : ''}>`;
    });
}

export async function deleteReport(id: string): Promise<FormState> {
  if (!(await guard())) return DENIED;
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('budget_reports').delete().eq('id', id).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return DENIED;
  refresh();
  return { ok: 'Звіт прибрано з архіву' };
}


// ---------------------------------------------------------------------
// Обкладинка картки івенту (фото в шапці). Не документ заходу.
// ---------------------------------------------------------------------
const COVER_MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export async function uploadCover(form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  const id = uuidSchema.safeParse(form.get('id'));
  const file = form.get('file');
  if (!id.success || !(file instanceof File) || !file.size) return { error: 'Оберіть фото' };
  const mime = COVER_MIME[file.name.toLowerCase().split('.').pop() ?? ''];
  if (!mime || (file.type && file.type !== mime && !(mime === 'image/jpeg' && file.type === 'image/jpg'))) return { error: 'Обкладинка — фото JPG, JPEG, PNG або WEBP' };
  if (file.size > 10 * 1024 * 1024) return { error: 'Фото більше за 10 МБ' };
  const supabase = await createClient();
  const { data: cur } = await supabase.from('growth_projects').select('cover_path').eq('id', id.data).maybeSingle<{ cover_path: string | null }>();
  if (!cur) return { error: 'Захід не знайдено' };
  const path = `covers/${id.data}/${crypto.randomUUID()}-${storageName(file.name)}`;
  const admin = createAdminClient();
  const { error: upErr } = await admin.storage.from('budget').upload(path, Buffer.from(await file.arrayBuffer()), { contentType: mime, upsert: false });
  if (upErr) {
    console.error('budget cover upload', upErr.message);
    return { error: 'Не вдалося зберегти фото. Спробуйте ще раз.' };
  }
  const { data, error } = await supabase.from('growth_projects').update({ cover_path: path, cover_mime: mime }).eq('id', id.data).select('id');
  if (error || !data?.length) {
    await admin.storage.from('budget').remove([path]);
    return { error: error ? dbError(error) : DENIED.error };
  }
  if (cur.cover_path) await admin.storage.from('budget').remove([cur.cover_path]);
  refresh();
  return { ok: 'Обкладинку збережено' };
}

export async function removeCover(id: string): Promise<FormState> {
  if (!(await guard())) return DENIED;
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data: cur } = await supabase.from('growth_projects').select('cover_path').eq('id', id).maybeSingle<{ cover_path: string | null }>();
  if (!cur) return { error: 'Захід не знайдено' };
  const { error } = await supabase.from('growth_projects').update({ cover_path: null, cover_mime: null }).eq('id', id);
  if (error) return { error: dbError(error) };
  if (cur.cover_path) await createAdminClient().storage.from('budget').remove([cur.cover_path]);
  refresh();
  return { ok: 'Обкладинку видалено' };
}

// ---------------------------------------------------------------------
// Кошторис: погодження кінцевої статті (✓ / ✕; повторне натискання — назад в «Очікує»).  Лише з правом погодження (суперадмін).
// ---------------------------------------------------------------------
export async function setItemApproval(id: string, value: 'approved' | 'rejected'): Promise<FormState> {
  const session = await guard();
  if (!session) return DENIED;
  if (!can(session.permissions, 'budget.approve')) return { error: 'Погоджувати статті кошторису може лише суперадміністратор' };
  if (!uuidSchema.safeParse(id).success || (value !== 'approved' && value !== 'rejected')) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data: cur } = await supabase.from('budget_estimate_items').select('approval').eq('id', id).maybeSingle<{ approval: string }>();
  if (!cur) return { error: 'Статтю не знайдено' };
  const next = cur.approval === value ? 'pending' : value;
  const { error } = await supabase.from('budget_estimate_items').update({ approval: next }).eq('id', id);
  if (error) return { error: dbError(error) };
  refresh();
  return { ok: next === 'approved' ? 'Погоджено' : next === 'rejected' ? 'Не погоджено' : 'Очікує погодження' };
}

// ---------------------------------------------------------------------
// Кошторис: «Факт» прямо в таблиці. Факт = сума оплачених витрат статті, тож змінюємо витрату:
//  немає витрати — створюємо (запитавши дату, джерело, статтю бюджету); одна — виправляємо її;
//  кілька — питаємо, яку виправити або додати нову. 0 витрат не видаляє — лише підказує, що скасувати.
// ---------------------------------------------------------------------
export type FactExpense = { id: string; title: string; amount: number; date: string };
export type FactResult =
  | { ok: string }
  | { error: string }
  | { need: 'fields'; amount: number }
  | { need: 'choose'; amount: number; fact: number; expenses: FactExpense[] }
  | { need: 'zero'; expenses: FactExpense[] };

const factFields = z.object({
  expense_date: date,
  funding_source: z.enum(['direct', 'received', 'personal']),
  category_id: uuidSchema,
  title: z.preprocess(blank, z.string().trim().max(300)),
});

export async function setItemFact(input: {
  itemId: string;
  value: string;
  target?: string; // id витрати, яку виправити, або 'new'
  fields?: { expense_date: string; funding_source: string; category_id: string; title?: string };
}): Promise<FactResult> {
  if (!(await guard())) return DENIED;
  if (!uuidSchema.safeParse(input.itemId).success) return { error: 'Невірні дані' };
  const total = parseAmount(String(input.value ?? ''));
  if (total == null) return { error: 'Сума — лише цифри, до двох знаків після коми, не менше 0' };
  const supabase = await createClient();
  const { data: item } = await supabase.from('budget_estimate_items').select('id, project_id, title').eq('id', input.itemId).maybeSingle<{ id: string; project_id: string; title: string }>();
  if (!item) return { error: 'Статтю не знайдено' };
  const { count: kids } = await supabase.from('budget_estimate_items').select('id', { count: 'exact', head: true }).eq('parent_id', item.id);
  if (kids) return { error: 'Факт статті з підпунктами рахується з підпунктів' };
  const { data: rows } = await supabase
    .from('budget_expenses')
    .select('id, title, amount, expense_date')
    .eq('estimate_item_id', item.id)
    .eq('status', 'paid')
    .order('expense_date');
  const paid = ((rows ?? []) as { id: string; title: string; amount: number; expense_date: string }[]).map((e) => ({ id: e.id, title: e.title, amount: Number(e.amount), date: e.expense_date }));
  const fact = round(paid.reduce((a, e) => a + e.amount, 0));
  if (round(total) === fact) return { ok: 'Без змін' };
  if (total === 0) return paid.length ? { need: 'zero', expenses: paid } : { ok: 'Без змін' };

  const target = input.target ?? (paid.length === 0 ? 'new' : paid.length === 1 ? paid[0].id : '');
  if (!target) return { need: 'choose', amount: total, fact, expenses: paid };

  if (target === 'new') {
    const add = round(total - fact);
    if (add <= 0) return { error: `Нова витрата має бути більшою за нуль: факт уже ${money(fact)}` };
    if (!input.fields) return { need: 'fields', amount: add };
    const f = factFields.safeParse(input.fields);
    if (!f.success) return { error: firstIssue(f.error) };
    const title = f.data.title.length >= 2 ? f.data.title : item.title.length >= 2 ? item.title : `Стаття ${item.title}`;
    const { error } = await supabase.from('budget_expenses').insert({
      category_id: f.data.category_id,
      title,
      amount: add,
      expense_date: f.data.expense_date,
      status: 'paid',
      funding_source: f.data.funding_source,
      estimate_item_id: item.id,
    });
    if (error) return { error: dbError(error) };
    refresh(`/growth-projects/${item.project_id}`);
    return { ok: `Додано витрату ${money(add)}` };
  }

  const exp = paid.find((e) => e.id === target);
  if (!exp) return { error: 'Витрату не знайдено' };
  const others = round(fact - exp.amount);
  const next = round(total - others);
  if (next <= 0) return { error: `Інші витрати статті вже ${money(others)} — сума цієї витрати має бути більшою за нуль` };
  const { data, error } = await supabase.from('budget_expenses').update({ amount: next }).eq('id', exp.id).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return DENIED;
  refresh(`/growth-projects/${item.project_id}`);
  return { ok: `Витрату «${exp.title}» виправлено: ${money(next)}` };
}

// ---------------------------------------------------------------------
// Документи бюджету: завантажити (з прив'язкою до заходу, статті, витрати), змінити дані, видалити
// ---------------------------------------------------------------------
const documentSchema = z.object({
  id: z.union([uuidSchema, z.literal('')]).optional(),
  title: z.string().trim().min(1, 'Вкажіть назву документа').max(300),
  doc_type: z.enum(DOC_TYPES as [string, ...string[]]),
  doc_date: z.preprocess(blank, z.union([date, z.literal('')])).transform((v) => v || null),
  project_id: optId,
  estimate_item_id: optId,
  expense_id: optId,
  comment: optText(1000),
});

export async function saveDocument(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  const parsed = documentSchema.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { id, ...v } = parsed.data;
  const supabase = await createClient();
  const projectPath = v.project_id ? `/growth-projects/${v.project_id}` : undefined;
  if (id) {
    const { data, error } = await supabase.from('budget_documents').update(v).eq('id', id).select('id');
    if (error) return { error: dbError(error) };
    if (!data?.length) return DENIED;
    refresh(projectPath);
    return { ok: 'Документ збережено' };
  }
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) return { error: 'Оберіть файл документа' };
  const up = await uploadFile(file, `docs/${v.project_id ?? 'general'}`);
  if ('error' in up) return { error: up.error };
  const { error } = await supabase.from('budget_documents').insert({ ...v, ...up.file });
  if (error) {
    await createAdminClient().storage.from('budget').remove([up.file.file_path]);
    return { error: dbError(error) };
  }
  refresh(projectPath);
  return { ok: 'Документ додано' };
}

export async function deleteDocument(id: string): Promise<FormState> {
  if (!(await guard())) return DENIED;
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('budget_documents').delete().eq('id', id).select('file_path');
  if (error) return { error: dbError(error) };
  if (!data?.length) return DENIED;
  const path = (data[0] as { file_path: string }).file_path;
  // Той самий файл може ще лишатися в картці витрати лише якщо його не прибрав тригер — перевіряємо
  const { count } = await supabase.from('budget_expenses').select('id', { count: 'exact', head: true }).eq('file_path', path);
  if (!count) await createAdminClient().storage.from('budget').remove([path]);
  refresh();
  return { ok: 'Документ видалено' };
}
