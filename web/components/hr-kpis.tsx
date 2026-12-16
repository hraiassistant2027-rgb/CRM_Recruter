import { createClient } from '@/lib/supabase/server';
import { todayKyiv } from '@/lib/time';
import type { WorkspaceCode } from '@/lib/workspace';
import type { HrKpis } from '@/components/hr-kpis-types';
import { HrKpisPanel } from '@/components/hr-kpis-panel';
import { loadCriticalIssues } from '@/lib/critical-issues';
import { loadDismissalStats } from '@/lib/dismissals';

// Ключові показники HR (за замовчуванням — поточний місяць)
export async function HrKpisSection({ ws, compact = false }: { ws: WorkspaceCode; compact?: boolean }) {
  const today = todayKyiv();
  const sb = await createClient({ workspace: ws });
  const from = `${today.slice(0, 8)}01`;
  const [{ data, error }, critical, dismissals] = await Promise.all([
    sb.rpc('hr_kpis', { p_from: from, p_to: today }),
    loadCriticalIssues(sb),
    loadDismissalStats(sb, from, today),
  ]);
  if (error || !data) return null;
  return <HrKpisPanel ws={ws} initial={{ ...(data as HrKpis), critical, dismissals }} today={today} compact={compact} />;
}
