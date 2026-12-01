'use server';
import { revalidatePath } from 'next/cache';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { insertApplication } from '@/lib/applications';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';

function refresh(candidateId?: string) {
  revalidatePath('/talent-pool');
  revalidatePath('/cold-base');
  if (candidateId) revalidatePath(`/candidates/${candidateId}`);
}

// Додати в «Перспективні кандидати»
export async function addToPool(candidateId: string, targetRole: string, reason: string, fromVacancy: string | null): Promise<FormState> {
  await requireSession();
  if (!uuidSchema.safeParse(candidateId).success) return { error: 'Невірний кандидат' };
  if (fromVacancy && !uuidSchema.safeParse(fromVacancy).success) fromVacancy = null;
  const supabase = await createClient();
  const { error } = await supabase.from('talent_pool').insert({
    candidate_id: candidateId,
    target_role: targetRole.trim().slice(0, 200) || null,
    reason: reason.trim().slice(0, 2000) || null,
    from_vacancy_id: fromVacancy,
  });
  if (error) return { error: error.code === '23505' ? 'Кандидат уже в перспективних' : translateError(error) };
  refresh(candidateId);
  return { ok: 'Додано в перспективні кандидати' };
}

// Прибрати з перспективних (запис лишається в історії)
export async function removeFromPool(entryId: string, why: string): Promise<FormState> {
  const session = await requireSession();
  if (!uuidSchema.safeParse(entryId).success) return { error: 'Невірний запис' };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('talent_pool')
    .update({ removed_at: new Date().toISOString(), removed_by: session.userId, removed_reason: why.trim().slice(0, 500) || null })
    .eq('id', entryId)
    .is('removed_at', null)
    .select('candidate_id');
  if (error) return { error: translateError(error) };
  if (!data?.length) return { error: 'Запис не знайдено' };
  refresh(data[0].candidate_id);
  return { ok: 'Прибрано з перспективних' };
}

// Теги кандидата
export async function setCandidateTags(candidateId: string, tags: string[]): Promise<FormState> {
  await requireSession();
  if (!uuidSchema.safeParse(candidateId).success) return { error: 'Невірний кандидат' };
  const clean = [...new Set(tags.map((t) => t.trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 30);
  const supabase = await createClient();
  const { data, error } = await supabase.from('candidates').update({ tags: clean }).eq('id', candidateId).select('id');
  if (error) return { error: translateError(error) };
  if (!data?.length) return { error: 'Немає права змінювати цього кандидата' };
  refresh(candidateId);
  return { ok: 'Теги збережено' };
}

// Додати кандидата з резерву / холодної бази у вакансію
export async function addSuggestedToVacancy(vacancyId: string, candidateId: string): Promise<FormState> {
  await requireSession();
  if (!uuidSchema.safeParse(vacancyId).success || !uuidSchema.safeParse(candidateId).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const r = await insertApplication(supabase, vacancyId, candidateId);
  if (r.error) return { error: r.error };
  revalidatePath(`/vacancies/${vacancyId}`);
  revalidatePath('/pipeline');
  return { ok: 'Додано у вакансію' };
}
