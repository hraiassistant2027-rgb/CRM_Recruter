// Довідники і типи для вакансій та воронки

// Категорії вакансій і кандидатів: окремі воронки, поля картки й аналітика
export const VACANCY_CATEGORIES = ['worker', 'office', 'itr'] as const;
export type VacancyCategory = (typeof VACANCY_CATEGORIES)[number];
export const CATEGORY_LABELS: Record<VacancyCategory, string> = {
  worker: 'Робочі спеціальності',
  office: 'Офісні',
  itr: 'ІТР (інженерно-технічні)',
};
export const CATEGORY_SHORT: Record<VacancyCategory, string> = { worker: 'Робоча', office: 'Офісна', itr: 'ІТР' };
export const isCategory = (v: unknown): v is VacancyCategory => (VACANCY_CATEGORIES as readonly unknown[]).includes(v);

export const VACANCY_STATUS_LABELS: Record<string, string> = {
  draft: 'Чернетка',
  open: 'Відкрита',
  on_hold: 'На паузі',
  closed: 'Закрита',
  cancelled: 'Скасована',
};

export const VACANCY_STATUS_TONE: Record<string, 'ok' | 'warn' | 'danger' | 'neutral'> = {
  draft: 'neutral',
  open: 'ok',
  on_hold: 'warn',
  closed: 'neutral',
  cancelled: 'danger',
};

// Три рівні пріоритету (старе «Терміново» об'єднано з «Високий»)
export const PRIORITY_LABELS: Record<string, string> = {
  high: 'Високий',
  normal: 'Середній',
  low: 'Низький',
};

// Поля звіту по вакансіях
export const WORK_PLACE_LABELS: Record<string, string> = { office: 'Офіс', site: "Об'єкт", remote: 'Віддалено' };
export const REQUEST_TYPE_LABELS: Record<string, string> = { new: 'Нова', replacement: 'Заміна', expansion: 'Розширення', maternity: 'Декрет' };
export const CLASS_INFO: Record<string, { label: string; days: number; traits: string; tactic: string }> = {
  A: { label: 'Легка', days: 30, traits: 'Масові позиції, великий ринок кандидатів', tactic: 'Job-сайти, швидкий відбір' },
  B: { label: 'Середня', days: 45, traits: 'Типові спеціалісти з досвідом', tactic: 'Job-сайти, база резюме, рекомендації' },
  C: { label: 'Складна', days: 90, traits: 'Вузькі спеціалісти, дефіцит на ринку', tactic: 'Активний пошук, LinkedIn, Telegram' },
  D: { label: 'Критична', days: 180, traits: 'Керівники, унікальна експертиза', tactic: 'Headhunting, прямий пошук' },
};

export type Stage = { id: string; code: string; name: string; color: string; sort_order: number; kind: string; sla_days: number | null; contact_kind: string | null };

export type VacancyRow = {
  id: string;
  title: string;
  site_id: string | null;
  department_id: string | null;
  hiring_manager_name: string | null;
  hiring_manager_id: string | null;
  recruiter_id: string | null;
  headcount: number;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  requirements: string | null;
  opened_at: string;
  closed_at: string | null;
  priority: string;
  status: string;
  pipeline_id: string;
  category: VacancyCategory;
  legal_entity_id: string | null;
  project_id: string | null;
  work_place: string | null;
  request_type: string | null;
  difficulty_class: string | null;
  planned_close_days: number | null;
  request_adjusted_at: string | null;
  client_emails: string | null;
  report_note: string | null;
  critical_issue: string | null;
  critical_issue_at: string | null;
  custom: Record<string, string | number | boolean | string[] | null> | null;
  created_at: string;
  updated_at: string;
};

export const VACANCY_COLUMNS =
  'id, title, site_id, department_id, hiring_manager_name, hiring_manager_id, recruiter_id, headcount, salary_min, salary_max, salary_currency, requirements, opened_at, closed_at, priority, status, pipeline_id, category, legal_entity_id, project_id, work_place, request_type, difficulty_class, planned_close_days, request_adjusted_at, report_note, critical_issue, critical_issue_at, client_emails, custom, created_at, updated_at';

export type BoardCard = {
  id: string;
  candidate_id: string;
  full_name: string;
  phone: string | null;
  category: string | null;
  current_position: string | null;
  city: string | null;
  stage_id: string;
  stage_changed_at: string;
  rejection_reason: string | null;
  last_note: string | null;
  last_note_at: string | null;
  notes_count: number;
  referred_by_name: string | null;
  photo_version: string | null;
};

export function salaryRange(min: number | null, max: number | null, currency: string): string {
  const f = (n: number) => new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 }).format(n);
  if (min == null && max == null) return '—';
  if (min != null && max != null) return min === max ? `${f(min)} ${currency}` : `${f(min)}–${f(max)} ${currency}`;
  return min != null ? `від ${f(min)} ${currency}` : `до ${f(max!)} ${currency}`;
}

// Скільки днів кандидат на поточному етапі (для підсвічування, якщо перевищено норму етапу)
export function daysOnStage(changedAt: string, now = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(changedAt).getTime()) / 86_400_000));
}

// Поля форми редагування вакансії — їх звіряємо, щоб не перезаписати зміни колеги
export const VACANCY_EDIT_LABELS: Record<string, string> = {
  title: 'назва', site_id: "об'єкт", department_id: 'підрозділ', hiring_manager_name: 'керівник-замовник',
  hiring_manager_id: 'керівник-замовник', recruiter_id: 'рекрутер', headcount: 'кількість місць', salary_min: 'зарплата від',
  salary_max: 'зарплата до', salary_currency: 'валюта', priority: 'пріоритет', status: 'статус', category: 'категорія',
  opened_at: 'дата відкриття', requirements: 'вимоги', legal_entity_id: 'юр. особа', project_id: 'проект',
  work_place: 'місце роботи', request_type: 'тип запиту', difficulty_class: 'клас складності',
  planned_close_days: 'планові дні закриття', request_adjusted_at: 'дата коригування запиту', report_note: 'примітка для звіту',
  client_emails: 'email замовника', custom: 'додаткові поля',
};
export const VACANCY_EDIT_KEYS = Object.keys(VACANCY_EDIT_LABELS);
