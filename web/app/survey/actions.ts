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

// Колега надсилає власний опитувальник онбордингу за посиланням (без входу в CRM)
export async function submitFormByToken(token: string, raw: Answers, name: string): Promise<{ ok?: string; error?: string }> {
  if (!/^[0-9a-f]{64}$/.test(token)) return { error: 'Посилання недійсне' };
  const admin = createAdminClient();
  const { data: f } = await admin.from('onboarding_forms').select('id, workspace_id, status, anonymous, questions').eq('token', token).maybeSingle();
  if (!f || f.status === 'draft') return { error: 'Посилання недійсне' };
  if (f.status === 'closed') return { error: 'Опитування вже завершено. Дякуємо!' };
  const questions = (f.questions ?? []) as AQuestion[];
  const { answers, missing } = cleanAnswers(questions, raw ?? {});
  if (missing.length) return { error: `Дайте відповідь на питання: ${missing.slice(0, 3).join('; ')}` };
  const respondent = f.anonymous ? null : String(name ?? '').trim().slice(0, 200);
  if (!f.anonymous && (!respondent || respondent.length < 2)) return { error: 'Вкажіть, будь ласка, ваше ім’я' };
  const { count } = await admin.from('onboarding_form_responses').select('id', { count: 'exact', head: true }).eq('form_id', f.id);
  if ((count ?? 0) >= 5000) return { error: 'Опитування вже зібрало максимум відповідей' };
  const { error } = await admin
    .from('onboarding_form_responses')
    .insert({ form_id: f.id, workspace_id: f.workspace_id, respondent_name: respondent, questions, answers, filled_by: 'link' });
  if (error) return { error: 'Не вдалося зберегти — спробуйте ще раз' };
  return { ok: 'Дякуємо!' };
}
