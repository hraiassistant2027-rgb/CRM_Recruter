-- =====================================================================
-- Вакансія: «Критична проблема» — коротко, що заважає закрити вакансію
-- (рекрутер пише в картці вакансії, і вакансія одразу з'являється на дашборді
-- у блоці «Вакансії під ризиком»). Порожнє поле — проблеми немає.
-- + нове джерело кандидатів «Реферальна програма».
-- =====================================================================

alter table public.vacancies
  add column if not exists critical_issue text check (critical_issue is null or length(critical_issue) between 1 and 500),
  add column if not exists critical_issue_at timestamptz,
  add column if not exists critical_issue_by uuid references public.profiles(id) on delete set null;

comment on column public.vacancies.critical_issue is 'Критична проблема вакансії (що заважає закрити). Показується на дашборді у «Вакансії під ризиком».';
comment on column public.vacancies.critical_issue_at is 'Коли критичну проблему записано або змінено.';
comment on column public.vacancies.critical_issue_by is 'Хто записав критичну проблему.';

create index if not exists vacancies_critical_issue_idx on public.vacancies (critical_issue_at desc)
  where critical_issue is not null and deleted_at is null;

insert into public.sources (name, sort_order, color)
select 'Реферальна програма', 4, '#0EA5E9' where not exists (select 1 from public.sources where lower(name) = lower('Реферальна програма'));
