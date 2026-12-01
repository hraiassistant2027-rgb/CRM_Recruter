'use server';
import { revalidatePath } from 'next/cache';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import { cleanAnswers, questionsFor, type AQuestion, type Answers, type Round } from '@/lib/adaptation';
import type { FormState } from '@/lib/form-state';

// HR заповнює анкету за працівника (під час розмови)
export async function submitSurveyAsHr(id: string, raw: Answers): Promise<{ ok?: string; error?: string }> {
  const session = await requireSession();
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірна анкета' };
  const supabase = await createClient();
  const { data: s } = await supabase.from('adaptation_surveys').select('id, status, questions, round, workspace_id').eq('id', id).maybeSingle();
  if (!s) return { error: 'Анкету не знайдено' };
  if (s.status === 'completed') return { error: 'Анкету вже заповнено' };
  let questions = s.questions as AQuestion[] | null;
  if (!questions) {
    const { data: qs } = await supabase.from('adaptation_questions').select('id, round, sort_order, text, kind, options').eq('is_active', true);
    questions = questionsFor((qs ?? []) as AQuestion[], s.round as Round);
  }
  const { answers, missing } = cleanAnswers(questions, raw ?? {});
  if (missing.length) return { error: `Дайте відповідь на питання: ${missing.slice(0, 3).join('; ')}` };
  const { data, error } = await supabase
    .from('adaptation_surveys')
    .update({ status: 'completed', completed_at: new Date().toISOString(), filled_by: 'hr', filled_by_user: session.userId, answers, questions })
    .eq('id', id)
    .select('id');
  if (error) return { error: translateError(error) };
  if (!data?.length) return { error: 'Немає права заповнювати цю анкету' };
  revalidatePath('/adaptation');
  return { ok: 'Збережено' };
}

const KINDS = ['scale', 'text', 'choice', 'yesno'];

export async function saveQuestion(input: { id?: string; round: number; text: string; kind: string; options: string[]; sort_order: number }): Promise<FormState> {
  await requireSession();
  if (![0, 1, 2, 3].includes(input.round) || !KINDS.includes(input.kind)) return { error: 'Невірні дані' };
  const text = input.text.trim();
  if (text.length < 3 || text.length > 500) return { error: 'Текст питання — від 3 до 500 символів' };
  const options = input.kind === 'choice' ? input.options.map((o) => o.trim()).filter(Boolean).slice(0, 10) : [];
  if (input.kind === 'choice' && options.length < 2) return { error: 'Для питання з варіантами вкажіть щонайменше 2 варіанти' };
  const row = { round: input.round, text, kind: input.kind, options, sort_order: Math.max(0, Math.min(999, Math.round(input.sort_order))) };
  const supabase = await createClient();
  const { error } =
    input.id && uuidSchema.safeParse(input.id).success
      ? await supabase.from('adaptation_questions').update(row).eq('id', input.id)
      : await supabase.from('adaptation_questions').insert(row);
  if (error) return { error: translateError(error) };
  revalidatePath('/adaptation');
  return { ok: 'Збережено. Зміни діють для анкет, які ще не надсилались.' };
}

export async function removeQuestion(id: string): Promise<FormState> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { error } = await supabase.from('adaptation_questions').update({ is_active: false }).eq('id', id);
  if (error) return { error: translateError(error) };
  revalidatePath('/adaptation');
  return { ok: 'Питання прибрано' };
}
