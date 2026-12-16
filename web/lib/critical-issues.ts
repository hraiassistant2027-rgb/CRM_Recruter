import type { SupabaseClient } from '@supabase/supabase-js';
import { isCategory } from '@/lib/vacancies';

export type CriticalIssue = { id: string; title: string; issue: string; since: string | null };

// Відкриті вакансії з записаною «Критичною проблемою» — для блоку «Вакансії під ризиком».
// Права і простір перевіряє база (RLS).
export async function loadCriticalIssues(sb: SupabaseClient, category: string | null = null): Promise<CriticalIssue[]> {
  let q = sb
    .from('vacancies')
    .select('id, title, critical_issue, critical_issue_at')
    .not('critical_issue', 'is', null)
    .is('deleted_at', null)
    .in('status', ['open', 'on_hold', 'draft'])
    .order('critical_issue_at', { ascending: false })
    .limit(50);
  if (category && isCategory(category)) q = q.eq('category', category);
  const { data, error } = await q;
  if (error || !data) return [];
  return data.map((v) => ({ id: v.id, title: v.title, issue: v.critical_issue, since: v.critical_issue_at }));
}
