'use server';
import type { HrKpis } from '@/components/hr-kpis-types';
import { requireSession } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { isWorkspaceCode } from '@/lib/workspace';
import { uuidSchema } from '@/lib/validation';
import { isCategory } from '@/lib/vacancies';
import type { Overview } from '@/components/dashboard-types';
import { loadCriticalIssues } from '@/lib/critical-issues';
import { loadDismissalStats } from '@/lib/dismissals';

// Дані воронки, відмов і джерел для одного блоку дашборда (фільтр «Для вакансії» без перезавантаження сторінки)
const isDate = (d: string | null | undefined) => !d || /^\d{4}-\d{2}-\d{2}$/.test(d);

export async function loadOverview(ws: string, vacancy: string | null, from: string | null = null, to: string | null = null): Promise<{ data?: Overview; error?: string }> {
  const session = await requireSession();
  if (!(can(session.permissions, 'analytics.read') || can(session.permissions, 'applications.read'))) return { error: 'Немає доступу' };
  if (!isWorkspaceCode(ws)) return { error: 'Невідомий простір' };
  if (vacancy && !uuidSchema.safeParse(vacancy).success) return { error: 'Невірна вакансія' };
  const sb = await createClient({ workspace: ws });
  if (!isDate(from) || !isDate(to)) return { error: 'Невірна дата' };
  if (from && to && from > to) return { error: 'Дата «з» пізніше за дату «по»' };
  const { data, error } = await sb.rpc('dashboard_overview', { p_vacancy: vacancy, p_from: from || null, p_to: to || null });
  if (error || !data) return { error: 'Не вдалося оновити дані' };
  return { data: data as Overview };
}

// Фонове отримання відгуків із сайтів вакансій (не частіше ніж раз на 15 хв на кабінет)
export async function autoSyncJobBoards(): Promise<{ imported: number }> {
  const session = await requireSession();
  if (!can(session.permissions, 'candidates.create')) return { imported: 0 };
  const { getWorkspaces } = await import('@/lib/workspace-server');
  const { syncJobBoards } = await import('@/lib/job-boards');
  const { current } = await getWorkspaces();
  if (!current) return { imported: 0 };
  try {
    const r = await syncJobBoards(await createClient(), current.id);
    return { imported: r.imported };
  } catch (e) {
    console.error('auto sync job boards', e);
    return { imported: 0 };
  }
}

// Ключові показники HR за період (лише цей блок дашборда)
export async function loadHrKpis(ws: string, from: string, to: string, category = ''): Promise<{ data?: HrKpis; error?: string }> {
  const session = await requireSession();
  if (!(can(session.permissions, 'analytics.read') || can(session.permissions, 'applications.read'))) return { error: 'Немає доступу' };
  if (!isWorkspaceCode(ws)) return { error: 'Невідомий простір' };
  if (!from || !to || !isDate(from) || !isDate(to)) return { error: 'Вкажіть період' };
  if (from > to) return { error: 'Дата «з» пізніше за дату «по»' };
  const sb = await createClient({ workspace: ws });
  const cat = isCategory(category) ? category : null;
  const [{ data, error }, critical, dismissals] = await Promise.all([
    sb.rpc('hr_kpis', { p_from: from, p_to: to, p_category: cat }),
    loadCriticalIssues(sb, cat),
    loadDismissalStats(sb, from, to, cat),
  ]);
  if (error || !data) return { error: 'Не вдалося оновити показники' };
  return { data: { ...(data as HrKpis), critical, dismissals } };
}
