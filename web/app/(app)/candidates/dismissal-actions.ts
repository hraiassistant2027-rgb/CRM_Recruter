'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import { isDismissalReason } from '@/lib/dismissals';
import type { FormState } from '@/lib/form-state';

export type DismissalInput = { date: string; reasons: string[]; other: string; note: string };

// «Звільнено» в картці кандидата (на вакансії, де він працевлаштований).
// input = null — звільнення знято. Перевірки дат і причин — у базі.
export async function saveDismissal(applicationId: string, candidateId: string, input: DismissalInput | null): Promise<FormState> {
  if (!uuidSchema.safeParse(applicationId).success || !uuidSchema.safeParse(candidateId).success) return { error: 'Невірний запис' };
  let patch: Record<string, unknown>;
  if (input) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date ?? '')) return { error: 'Вкажіть дату звільнення' };
    const reasons = [...new Set((input.reasons ?? []).filter(isDismissalReason))];
    if (!reasons.length) return { error: 'Виберіть хоча б одну причину' };
    const other = String(input.other ?? '').trim();
    const note = String(input.note ?? '').trim();
    if (reasons.includes('other') && !other) return { error: 'Опишіть іншу причину' };
    if (other.length > 300) return { error: 'Інша причина — не довше 300 символів' };
    if (note.length > 1000) return { error: 'Коментар — не довше 1000 символів' };
    patch = { dismissed_on: input.date, dismissal_reasons: reasons, dismissal_other: reasons.includes('other') ? other : null, dismissal_note: note || null };
  } else {
    patch = { dismissed_on: null };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from('applications').update(patch).eq('id', applicationId).eq('candidate_id', candidateId).select('id');
  if (error) return { error: translateError(error) };
  if (!data?.length) return { error: 'Немає права змінювати цей відгук' };
  revalidatePath(`/candidates/${candidateId}`);
  revalidatePath('/candidates');
  revalidatePath('/', 'layout');
  return { ok: input ? 'Збережено — враховано в статистиці звільнень' : 'Позначку «Звільнено» знято' };
}
