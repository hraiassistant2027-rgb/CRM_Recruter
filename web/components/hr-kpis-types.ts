import type { DismissalStats } from '@/lib/dismissals';
export type HrKpis = {
  hires: number;
  time_to_hire: number | null;
  time_to_fill: number | null;
  closed_vacancies: number;
  new_candidates: number;
  new_applications: number;
  offers: { made: number; accepted: number; declined: number; pending: number };
  interviews: { total: number; done: number; no_show: number };
  headcount: { needed: number; hired: number };
  overdue: { id: string; title: string; days: number; plan: number }[];
  no_candidates: { id: string; title: string; days: number }[];
  /** Вакансії з «Критичною проблемою» (з картки вакансії) */
  critical?: { id: string; title: string; issue: string; since: string | null }[];
  /** Звільнення за період (з картки кандидата) */
  dismissals?: DismissalStats | null;
  stuck_total: number;
  stuck: { candidate_id: string; name: string; vacancy_id: string; vacancy: string; stage: string; days: number; over: number }[];
  recruiters: { id: string; avatar: string | null; name: string; vacancies: number; active: number; hires: number; closed?: number; time_to_hire: number | null; stuck: number }[];
};
