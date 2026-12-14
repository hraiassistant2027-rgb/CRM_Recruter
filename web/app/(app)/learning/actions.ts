'use server';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import { todayKyiv } from '@/lib/time';
import { computeRemindAt } from '@/lib/tasks';
import { appUrl } from '@/lib/env';
import { LEARNING_COLUMNS, matchUniversity, calendarDay, eventDates, foundEventSchema, taskBody, type LearningEvent } from '@/lib/learning';
import { learningConfigured, runLearningScan } from '@/lib/learning-scan';
import type { FormState } from '@/lib/form-state';
import { ImportError, eventFromLink } from '@/lib/link-import';

function refresh() {
  revalidatePath('/learning');
  revalidatePath('/career-events');
  revalidatePath('/universities', 'layout');
  revalidatePath('/tasks');
  revalidatePath('/calendar');
  revalidatePath('/');
}

const DAY = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', timeZone: 'UTC' });

// Галочка: поставити захід у «Мої задачі» / «Календар задач» (нагадування о 9:00 напередодні) або прибрати
export async function toggleLearningEvent(eventId: string, picked: boolean): Promise<FormState> {
  const session = await requireSession();
  const id = uuidSchema.safeParse(eventId);
  if (!id.success) return { error: 'Невірний захід' };
  const supabase = await createClient();
  const { data: mark } = await supabase
    .from('learning_marks')
    .select('status, task_id')
    .eq('event_id', id.data)
    .eq('user_id', session.userId)
    .maybeSingle<{ status: string; task_id: string | null }>();

  if (!picked) {
    if (mark?.task_id) await supabase.from('recruiter_tasks').delete().eq('id', mark.task_id);
    const { error } = await supabase.from('learning_marks').delete().eq('event_id', id.data).eq('user_id', session.userId);
    if (error) return { error: translateError(error) };
    refresh();
    return { ok: 'Прибрано з календаря' };
  }

  if (mark?.status === 'picked' && mark.task_id) return { ok: 'Уже в календарі' };
  const { data: ev, error: evErr } = await supabase.from('learning_events').select(LEARNING_COLUMNS).eq('id', id.data).maybeSingle<LearningEvent>();
  if (evErr || !ev) return { error: 'Захід не знайдено' };
  const day = calendarDay(ev, todayKyiv());
  const remindAt = computeRemindAt(day, null, day ? 1440 : null);
  const { data: task, error: tErr } = await supabase
    .from('recruiter_tasks')
    .insert({
      body: taskBody(ev),
      due_date: day,
      remind_before_min: day ? 1440 : null,
      remind_at: remindAt?.toISOString() ?? null,
      reminded_at: remindAt && remindAt.getTime() < Date.now() - 60_000 ? new Date().toISOString() : null,
    })
    .select('id')
    .single<{ id: string }>();
  if (tErr) return { error: translateError(tErr) };
  const { error } = await supabase
    .from('learning_marks')
    .upsert({ user_id: session.userId, event_id: id.data, status: 'picked', task_id: task.id }, { onConflict: 'user_id,event_id' });
  if (error) {
    await supabase.from('recruiter_tasks').delete().eq('id', task.id);
    return { error: translateError(error) };
  }
  refresh();
  return {
    ok: day
      ? `Додано в календар на ${DAY.format(new Date(`${day}T00:00:00Z`))}, нагадаю напередодні`
      : `Додано в «Мої задачі» без дати (${eventDates(ev)}) — дату можна поставити в задачі`,
  };
}

// «Не цікаво» — прибрати зі свого списку (іншим захід лишається); повернути — знову показати
export async function hideLearningEvent(eventId: string, hidden: boolean): Promise<FormState> {
  const session = await requireSession();
  const id = uuidSchema.safeParse(eventId);
  if (!id.success) return { error: 'Невірний захід' };
  const supabase = await createClient();
  if (hidden) {
    const { data: mark } = await supabase
      .from('learning_marks')
      .select('task_id')
      .eq('event_id', id.data)
      .eq('user_id', session.userId)
      .maybeSingle<{ task_id: string | null }>();
    if (mark?.task_id) await supabase.from('recruiter_tasks').delete().eq('id', mark.task_id);
    const { error } = await supabase
      .from('learning_marks')
      .upsert({ user_id: session.userId, event_id: id.data, status: 'hidden', task_id: null }, { onConflict: 'user_id,event_id' });
    if (error) return { error: translateError(error) };
  } else {
    const { error } = await supabase.from('learning_marks').delete().eq('event_id', id.data).eq('user_id', session.userId).eq('status', 'hidden');
    if (error) return { error: translateError(error) };
  }
  refresh();
  return { ok: hidden ? 'Приховано' : 'Повернуто в список' };
}

const manualSchema = z.object({
  title: z.string().trim().min(3, 'Вкажіть назву заходу').max(300),
  provider: z.string().trim().max(200),
  start_date: z.string().trim(),
  end_date: z.string().trim(),
  dates_text: z.string().trim().max(200),
  format: z.enum(['online', 'offline', 'hybrid']),
  city: z.string().trim().max(100),
  price: z.string().trim().max(100),
  url: z.union([
    z.literal(''),
    z
      .string()
      .trim()
      .regex(/^https?:\/\/[^\s]+$/, 'Посилання має починатися з https://')
      .max(1000),
  ]),
  region: z.enum(['ua', 'intl']),
  topic: z.string().trim().max(100),
  kind: z.enum(['training', 'career']),
  university_id: z.union([z.literal(''), uuidSchema]),
  item_type: z.enum(['event', 'course', 'research', 'case', 'template', 'tool', 'article']),
  published_date: z.string().trim(),
  summary: z.string().trim().max(1000),
  value: z.string().trim().max(1000),
});

// Додати захід вручну (бачить уся команда)
export async function addLearningEvent(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireSession();
  const parsed = manualSchema.safeParse(
    Object.fromEntries(
      ['title', 'provider', 'start_date', 'end_date', 'dates_text', 'format', 'city', 'price', 'url', 'region', 'topic', 'kind', 'university_id', 'summary', 'value', 'published_date'].map((k) => [k, formData.get(k) ?? '']).concat([['item_type', formData.get('item_type') ?? 'event']]),
    ),
  );
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Перевірте дані' };
  const d = parsed.data;
  if (d.start_date && d.end_date && d.end_date < d.start_date) return { error: 'Дата завершення раніше за початок' };
  if (!d.url && d.kind !== 'career') return { error: 'Додайте посилання на захід' };
  // Схема автопошуку вимагає посилання; для заходу вузу без нього підставляємо заглушку і прибираємо її
  const { university: _u, ...e } = foundEventSchema.parse({ ...d, url: d.url || 'https://x', is_free: /безкошт|free/i.test(d.price) || null });
  const supabase = await createClient();
  const { error } = await supabase.from('learning_events').insert({
    ...e,
    url: d.url || null,
    kind: d.kind,
    university_id: d.kind === 'career' && d.university_id ? d.university_id : null,
    origin: 'manual',
    created_by: session.userId,
  });
  if (error) return { error: error.code === '23505' ? 'Такий захід уже є в списку' : translateError(error) };
  refresh();
  return { ok: 'Захід додано' };
}

export async function deleteLearningEvent(eventId: string): Promise<FormState> {
  await requireSession();
  const id = uuidSchema.safeParse(eventId);
  if (!id.success) return { error: 'Невірний захід' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('learning_events').delete().eq('id', id.data).select('id');
  if (error) return { error: translateError(error) };
  if (!data?.length) return { error: 'Видалити можна лише захід, який ви додали вручну' };
  refresh();
  return { ok: 'Видалено' };
}

// «Шукати зараз»: не частіше ніж раз на годину для всієї команди
export async function scanLearningNow(): Promise<FormState> {
  await requireSession();
  if (!learningConfigured()) return { error: 'Автопошук не підключено: на сервері немає ключа ANTHROPIC_API_KEY.' };
  const admin = createAdminClient();
  // Адреса сайту, на яку база звертається за розкладом
  await admin.rpc('push_register_url', { p_url: appUrl() }).then(({ error: e }) => e && console.error('push_register_url', e.message));
  const { data, error } = await admin.rpc('learning_scan_begin', { p_token: null, p_min_minutes: 60 });
  if (error) return { error: 'Не вдалося запустити пошук. Спробуйте пізніше.' };
  if (!data) return { error: 'Пошук уже йде або був менше години тому. Спробуйте трохи згодом.' };
  after(() => runLearningScan().then(() => revalidatePath('/learning')));
  return { ok: 'Пошук запущено. Нові заходи з’являться за кілька хвилин — я надішлю сповіщення.' };
}

const linkSchema = z.object({
  url: z.string().trim().regex(/^https?:\/\/[^\s]+$/, 'Вставте посилання, що починається з https://').max(1000),
  kind: z.enum(['training', 'career']),
  university_id: z.union([z.literal(''), uuidSchema]),
});

// «Додати за посиланням»: AI читає сторінку заходу і сам заповнює всі колонки
export async function addEventFromLink(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireSession();
  const parsed = linkSchema.safeParse({ url: formData.get('url') ?? '', kind: formData.get('kind') ?? 'training', university_id: formData.get('university_id') ?? '' });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Невірне посилання' };
  const { url, kind } = parsed.data;
  let ev;
  try {
    ev = await eventFromLink(url, kind);
  } catch (e) {
    return { error: e instanceof ImportError ? e.message : 'Не вдалося прочитати сторінку.' };
  }
  const supabase = await createClient();
  let universityId: string | null = parsed.data.university_id || null;
  if (kind === 'career' && !universityId) {
    const { data: unis } = await supabase.from('universities').select('id, name, short_name').limit(500);
    universityId = matchUniversity(ev.university ?? [ev.title, ev.provider].filter(Boolean).join(' '), (unis ?? []) as { id: string; name: string; short_name: string | null }[]);
  }
  const { university: _u, ...row } = ev;
  const { error } = await supabase.from('learning_events').insert({ ...row, kind, university_id: kind === 'career' ? universityId : null, origin: 'manual', created_by: session.userId });
  if (error) return { error: error.code === '23505' ? 'Такий захід уже є в списку' : translateError(error) };
  refresh();
  return { ok: `Додано: ${ev.title} — ${eventDates({ starts_on: ev.starts_on, ends_on: ev.ends_on, dates_text: ev.dates_text })}` };
}
