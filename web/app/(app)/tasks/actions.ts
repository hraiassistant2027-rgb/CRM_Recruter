'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import { kyivToDate } from '@/lib/time';
import { computeRemindAt, TASK_COLUMNS, type Task } from '@/lib/tasks';
import type { FormState } from '@/lib/form-state';

const taskSchema = z
  .object({
    body: z.string().trim().min(1, 'Напишіть або продиктуйте задачу').max(2000, 'Задовгий текст (максимум 2000 символів)'),
    date: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Невірна дата')]),
    time: z.union([z.literal(''), z.string().regex(/^\d{1,2}:\d{2}$/, 'Невірний час')]),
    remind: z.union([z.literal(''), z.coerce.number().int().min(0).max(10080)]),
  })
  .refine((d) => !d.time || d.date, { message: 'Щоб указати час, оберіть і дату', path: ['time'] });

function parse(formData: FormData) {
  return taskSchema.safeParse({
    body: formData.get('body') ?? '',
    date: formData.get('date') ?? '',
    time: formData.get('time') ?? '',
    remind: formData.get('remind') ?? '',
  });
}

function rowOf(d: z.infer<typeof taskSchema>) {
  const date = d.date || null;
  const time = d.time || null;
  const before = d.remind === '' || !date ? null : d.remind;
  const remindAt = computeRemindAt(date, time, before);
  return {
    body: d.body,
    due_date: date,
    due_at: date && time ? kyivToDate(date, time)?.toISOString() ?? null : null,
    remind_before_min: before,
    remind_at: remindAt?.toISOString() ?? null,
    // Час нагадування вже минув — не показуємо його заднім числом
    reminded_at: remindAt && remindAt.getTime() < Date.now() - 60_000 ? new Date().toISOString() : null,
  };
}

function refresh() {
  revalidatePath('/tasks');
  revalidatePath('/calendar');
  revalidatePath('/');
}

export async function createTask(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireSession();
  const parsed = parse(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Перевірте дані' };
  const supabase = await createClient();
  const { error } = await supabase.from('recruiter_tasks').insert(rowOf(parsed.data));
  if (error) return { error: translateError(error) };
  refresh();
  return { ok: 'Задачу додано' };
}

export async function updateTask(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireSession();
  const id = uuidSchema.safeParse(formData.get('id'));
  if (!id.success) return { error: 'Задачу не знайдено' };
  const parsed = parse(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Перевірте дані' };
  const supabase = await createClient();
  const row: Partial<ReturnType<typeof rowOf>> = rowOf(parsed.data);
  // Нагадування не змінилось — не показуємо вже закрите нагадування ще раз
  const { data: old } = await supabase.from('recruiter_tasks').select('remind_at').eq('id', id.data).maybeSingle<{ remind_at: string | null }>();
  const same = (a: string | null | undefined, b: string | null | undefined) => (a ? new Date(a).getTime() : null) === (b ? new Date(b).getTime() : null);
  if (old && same(old.remind_at, row.remind_at)) delete row.reminded_at;
  const { error } = await supabase.from('recruiter_tasks').update(row).eq('id', id.data);
  if (error) return { error: translateError(error) };
  refresh();
  return { ok: 'Збережено' };
}

export async function setTaskDone(id: string, done: boolean): Promise<void> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success) return;
  const supabase = await createClient();
  await supabase.from('recruiter_tasks').update({ done_at: done ? new Date().toISOString() : null }).eq('id', id);
  refresh();
}

export async function deleteTask(id: string): Promise<void> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success) return;
  const supabase = await createClient();
  await supabase.from('recruiter_tasks').delete().eq('id', id);
  refresh();
}

// Нагадування, що спрацюють найближчим часом (і ті, що вже настали, але ще не закриті)
export async function upcomingReminders(): Promise<Task[]> {
  await requireSession();
  const supabase = await createClient();
  const until = new Date(Date.now() + 3 * 60 * 60_000).toISOString();
  const { data } = await supabase
    .from('recruiter_tasks')
    .select(TASK_COLUMNS)
    .is('reminded_at', null)
    .is('done_at', null)
    .not('remind_at', 'is', null)
    .lte('remind_at', until)
    .order('remind_at')
    .limit(50);
  return (data ?? []) as Task[];
}

// Закрити нагадування: «ok» — переглянуто, «done» — задачу виконано, «snooze» — нагадати пізніше
export async function answerReminder(id: string, action: 'ok' | 'done' | 'snooze', minutes = 10): Promise<void> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success) return;
  const supabase = await createClient();
  const now = new Date();
  const patch =
    action === 'snooze'
      ? { remind_at: new Date(now.getTime() + Math.min(Math.max(minutes, 1), 1440) * 60_000).toISOString() }
      : action === 'done'
        ? { reminded_at: now.toISOString(), done_at: now.toISOString() }
        : { reminded_at: now.toISOString() };
  await supabase.from('recruiter_tasks').update(patch).eq('id', id);
  refresh();
}
