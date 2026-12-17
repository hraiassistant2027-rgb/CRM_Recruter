'use server';
import { revalidatePath } from 'next/cache';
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
import { BUDGET_STATUSES, nextDate, PERIOD_LABELS, type RecurringPeriod } from '@/lib/budget';
import type { FormState } from '@/lib/form-state';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Вкажіть дату');
const blank = (v: unknown) => (v == null ? '' : v);
const optId = z.preprocess(blank, z.union([uuidSchema, z.literal('')])).transform((v) => v || null);
const optText = (max: number) => z.preprocess(blank, z.string().trim().max(max)).transform((v) => v || null);
const amount = z.preprocess(
  (v) => (typeof v === 'string' ? v.replace(/\s/g, '').replace(',', '.') : v),
  z.coerce.number({ message: 'Вкажіть суму' }).positive('Сума має бути більше нуля').max(100_000_000, 'Завелика сума'),
);
const round = (n: number) => Math.round(n * 100) / 100;

async function guard() {
  const session = await requireSession();
  if (!can(session.permissions, 'budget.manage')) return null;
  return session;
}
const DENIED = { error: 'Недостатньо прав для цієї дії' };

function refresh(extra?: string) {
  for (const p of ['/budget', '/budget/expenses', '/budget/recurring', '/budget/calendar', '/budget/reports']) revalidatePath(p);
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
  if ((v.status === 'approved' || v.status === 'rejected') && v.status !== old?.status && !can(session.permissions, 'budget.approve')) {
    return { error: 'Погоджувати і відхиляти витрати може лише керівник з правом погодження' };
  }
  const row: Record<string, unknown> = { ...v, amount: round(v.amount), project_id: v.estimate_item_id ? null : v.project_id };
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
  status: z.enum(['pending', 'approved', 'rejected', 'paid']),
  approval_note: optText(1000),
  expense_date: z.preprocess(blank, z.union([date, z.literal('')])).transform((v) => v || null),
});

// Погодження, відхилення, «оплачено», повернення на погодження
export async function decideExpense(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await guard();
  if (!session) return DENIED;
  const parsed = decisionSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  if ((v.status === 'approved' || v.status === 'rejected') && !can(session.permissions, 'budget.approve')) {
    return { error: 'Погоджувати і відхиляти витрати може лише керівник з правом погодження' };
  }
  if (v.status === 'rejected' && !v.approval_note) return { error: 'Напишіть, чому витрату відхилено' };
  const row: Record<string, unknown> = { status: v.status };
  if (v.approval_note !== null) row.approval_note = v.approval_note;
  if (v.status === 'paid' && v.expense_date) row.expense_date = v.expense_date;
  const supabase = await createClient();
  const { data, error } = await supabase.from('budget_expenses').update(row).eq('id', v.id).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return DENIED;
  refresh();
  const labels = { pending: 'Повернуто на погодження', approved: 'Погоджено', rejected: 'Відхилено', paid: 'Позначено оплаченим' };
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

const fundingSchema = z.object({
  project_id: uuidSchema,
  kind: z.enum(['income', 'refund']),
  amount,
  received_on: date,
  source: optText(200),
  comment: optText(1000),
});

export async function saveFunding(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await guard())) return DENIED;
  const parsed = fundingSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from('budget_funding').insert({ ...parsed.data, amount: round(parsed.data.amount) });
  if (error) return { error: dbError(error) };
  refresh(`/growth-projects/${parsed.data.project_id}`);
  return { ok: parsed.data.kind === 'income' ? 'Надходження записано' : 'Повернення записано' };
}

export async function deleteFunding(id: string, projectId: string): Promise<FormState> {
  if (!(await guard())) return DENIED;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(projectId).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('budget_funding').delete().eq('id', id).select('id');
  if (error) return { error: dbError(error) };
  if (!data?.length) return DENIED;
  refresh(`/growth-projects/${projectId}`);
  return { ok: 'Запис видалено' };
}
