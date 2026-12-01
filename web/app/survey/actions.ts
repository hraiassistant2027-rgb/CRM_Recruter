'use server';
import { createAdminClient } from '@/lib/supabase/admin';
import { cleanAnswers, type AQuestion, type Answers } from '@/lib/adaptation';

// Працівник надсилає анкету за секретним посиланням (без входу в CRM)
export async function submitSurveyByToken(token: string, raw: Answers): Promise<{ ok?: string; error?: string }> {
  if (!/^[0-9a-f]{64}$/.test(token)) return { error: 'Посилання недійсне' };
  const admin = createAdminClient();
  const { data: s } = await admin.from('adaptation_surveys').select('id, status, questions').eq('token', token).maybeSingle();
  if (!s || s.status === 'cancelled') return { error: 'Посилання недійсне' };
  if (s.status === 'completed') return { error: 'Анкету вже заповнено. Дякуємо!' };
  const questions = (s.questions ?? []) as AQuestion[];
  const { answers, missing } = cleanAnswers(questions, raw ?? {});
  if (missing.length) return { error: `Дайте відповідь на питання: ${missing.slice(0, 3).join('; ')}` };
  const { error } = await admin
    .from('adaptation_surveys')
    .update({ status: 'completed', completed_at: new Date().toISOString(), filled_by: 'employee', answers })
    .eq('id', s.id)
    .neq('status', 'completed');
  if (error) return { error: 'Не вдалося зберегти — спробуйте ще раз' };
  return { ok: 'Дякуємо!' };
}
