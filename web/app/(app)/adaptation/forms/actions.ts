'use server';
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import { cleanAnswers, type Answers } from '@/lib/adaptation';
import { cleanForm, type FormQuestion, type FormStatus } from '@/lib/onboarding-forms';

type Result = { ok?: string; error?: string; id?: string };

// Зберегти опитувальник із конструктора (новий або наявний)
export async function saveForm(input: {
  id?: string;
  title: string;
  description: string;
  anonymous: boolean;
  status: FormStatus;
  questions: FormQuestion[];
}): Promise<Result> {
  await requirePermission('applications.update');
  const r = cleanForm(input ?? {});
  if ('error' in r) return { error: r.error };
  const supabase = await createClient();
  const isEdit = input.id && uuidSchema.safeParse(input.id).success;
  const { data, error } = isEdit
    ? await supabase.from('onboarding_forms').update(r.form).eq('id', input.id!).select('id').maybeSingle()
    : await supabase.from('onboarding_forms').insert(r.form).select('id').single();
  if (error) return { error: translateError(error) };
  if (!data) return { error: 'Опитувальник не знайдено або немає права його змінювати' };
  revalidatePath('/adaptation');
  return { ok: r.form.status === 'draft' ? 'Чернетку збережено' : 'Опитувальник збережено', id: data.id };
}

export async function setFormStatus(id: string, status: FormStatus): Promise<Result> {
  await requirePermission('applications.update');
  if (!uuidSchema.safeParse(id).success || !['draft', 'active', 'closed'].includes(status)) return { error: 'Невірні дані' };
  const supabase = await createClient();
  if (status === 'active') {
    const { data: f } = await supabase.from('onboarding_forms').select('questions').eq('id', id).maybeSingle();
    if (!f || !(f.questions as unknown[]).length) return { error: 'Спочатку додайте питання' };
  }
  const { error } = await supabase.from('onboarding_forms').update({ status }).eq('id', id);
  if (error) return { error: translateError(error) };
  revalidatePath('/adaptation');
  return { ok: status === 'active' ? 'Опитування запущено' : status === 'closed' ? 'Опитування завершено' : 'Повернуто в чернетки' };
}

export async function deleteForm(id: string): Promise<Result> {
  await requirePermission('applications.update');
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { error } = await supabase.from('onboarding_forms').delete().eq('id', id);
  if (error) return { error: translateError(error) };
  revalidatePath('/adaptation');
  return { ok: 'Опитувальник видалено' };
}

export async function deleteResponse(id: string): Promise<Result> {
  await requirePermission('applications.update');
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { error } = await supabase.from('onboarding_form_responses').delete().eq('id', id);
  if (error) return { error: translateError(error) };
  revalidatePath('/adaptation');
  return { ok: 'Відповідь видалено' };
}

// HR заповнює опитувальник за колегу (наприклад, під час розмови)
export async function submitFormAsHr(formId: string, raw: Answers, name: string): Promise<Result> {
  const session = await requirePermission('applications.update');
  if (!uuidSchema.safeParse(formId).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data: f } = await supabase.from('onboarding_forms').select('id, questions, anonymous, status').eq('id', formId).maybeSingle();
  if (!f) return { error: 'Опитувальник не знайдено' };
  if (f.status === 'draft') return { error: 'Опитувальник ще в чернетці — спершу запустіть його' };
  const questions = f.questions as FormQuestion[];
  const { answers, missing } = cleanAnswers(questions, raw ?? {});
  if (missing.length) return { error: `Дайте відповідь на питання: ${missing.slice(0, 3).join('; ')}` };
  const respondent = f.anonymous ? null : (name ?? '').trim().slice(0, 200) || null;
  // простір відповіді ставить тригер — той самий, що в опитувальника
  const { error } = await supabase.from('onboarding_form_responses').insert({
    form_id: f.id,
    respondent_name: respondent,
    questions,
    answers,
    filled_by: 'hr',
    filled_by_user: session.userId,
  });
  if (error) return { error: translateError(error) };
  revalidatePath('/adaptation');
  return { ok: 'Збережено' };
}
