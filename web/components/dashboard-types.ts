import type { FunnelRow, Slice } from '@/components/dashboard-charts';

export type Overview = {
  funnel: FunnelRow[];
  reasons: { name: string; side: 'company' | 'candidate'; count: number }[];
  sources: (Slice & { source_id: string | null; apply: number; search: number; hired: number })[];
  open_vacancies: { id: string; title: string; days: number; color: string }[];
  avg_open_days: number | null;
};
