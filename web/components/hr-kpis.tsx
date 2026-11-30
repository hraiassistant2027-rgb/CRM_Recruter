import { createClient } from '@/lib/supabase/server';
import { todayKyiv } from '@/lib/time';
import type { WorkspaceCode } from '@/lib/workspace';
import type { HrKpis } from '@/components/hr-kpis-types';
import { HrKpisPanel } from '@/components/hr-kpis-panel';

// Ключові показники HR (за замовчуванням — поточний місяць)
export async function HrKpisSection({ ws, compact = false }: { ws: WorkspaceCode; compact?: boolean }) {
  const today = todayKyiv();
  const sb = await createClient({ workspace: ws });
  const { data, error } = await sb.rpc('hr_kpis', { p_from: `${today.slice(0, 8)}01`, p_to: today });
  if (error || !data) return null;
  return <HrKpisPanel ws={ws} initial={data as HrKpis} today={today} compact={compact} />;
}
