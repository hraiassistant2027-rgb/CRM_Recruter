import type { SupabaseClient } from '@supabase/supabase-js';
import { isCategory } from '@/lib/vacancies';

// Причини звільнення (коди — як у перевірці бази applications_dismissal_reasons_chk)
export const DISMISSAL_REASONS = [
  ['salary', 'Зарплата'],
  ['manager', 'Керівник'],
  ['workload', 'Багато роботи'],
  ['company', 'Складно працювати в компанії'],
  ['no_reservation', 'Не бронюємо'],
  ['conflict', 'Конфлікт'],
  ['relocation', 'Переїзд'],
  ['other_job', 'Знайшов іншу роботу'],
  ['family', 'Сімейні обставини'],
  ['fired', 'Звільнений компанією'],
  ['other', 'Інша'],
] as const;

export type DismissalReason = (typeof DISMISSAL_REASONS)[number][0];
export const DISMISSAL_LABELS: Record<string, string> = Object.fromEntries(DISMISSAL_REASONS);
export const isDismissalReason = (v: unknown): v is DismissalReason => typeof v === 'string' && v in DISMISSAL_LABELS;

/** Причини одним рядком: «Керівник, графік без вихідних» (замість «Інша» — її текст) */
export function reasonsText(reasons: string[] | null | undefined, other?: string | null): string {
  return (reasons ?? []).map((r) => (r === 'other' && other ? other : DISMISSAL_LABELS[r] ?? r)).join(', ');
}

/** Скільки пропрацював: «3 міс. 10 дн.» */
export function workedText(hiredAt: string, dismissedOn: string): string {
  const a = new Date(`${new Date(hiredAt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' })}T00:00:00Z`);
  const b = new Date(`${dismissedOn}T00:00:00Z`);
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() < a.getUTCDate()) months -= 1;
  const anchor = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + months, a.getUTCDate()));
  const days = Math.max(0, Math.round((b.getTime() - anchor.getTime()) / 86400000));
  if (months <= 0) return `${Math.max(0, Math.round((b.getTime() - a.getTime()) / 86400000))} дн.`;
  return days ? `${months} міс. ${days} дн.` : `${months} міс.`;
}

export type DismissalStats = {
  dismissed: number;
  early: number;
  reasons: { code: string; count: number }[];
  hires: number;
  hires_left: number;
  hires_left_early: number;
  cohort: number;
  cohort_stayed: number;
};

// Статистика звільнень простору (права і простір перевіряє база)
export async function loadDismissalStats(sb: SupabaseClient, from: string, to: string, category: string | null = null, mine = false): Promise<DismissalStats | null> {
  const { data, error } = await sb.rpc('dismissal_stats', { p_from: from, p_to: to, p_category: category && isCategory(category) ? category : null, p_mine: mine });
  if (error || !data) return null;
  return data as DismissalStats;
}
