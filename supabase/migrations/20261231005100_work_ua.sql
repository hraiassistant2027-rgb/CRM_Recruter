-- =====================================================================
-- Сайти вакансій: другий провайдер — Work.ua (api.work.ua, вхід логіном і паролем).
-- Кабінетів може бути кілька в кожному просторі (KAN Talent / HomeHub).
--  - auth_error: Work.ua не прийняв пароль. Після 10 невдалих спроб Work.ua блокує вхід на добу,
--    тому CRM більше не пробує, доки адміністратор не введе новий пароль.
--  - blocked: Work.ua заблокував компанію (403) — знімає лише менеджер Work.ua.
--  - cursor_id / recheck_at: останній імпортований відгук і час щоденної повторної перевірки
--    (Work.ua радить раз на добу перечитувати відгуки за 1–2 дні — частина приходить із запізненням).
--  - quota: залишки публікацій і відкриттів контактів з останньої синхронізації.
-- =====================================================================
alter table public.job_board_accounts drop constraint if exists job_board_accounts_provider_check;
alter table public.job_board_accounts add constraint job_board_accounts_provider_check
  check (provider in ('robota_ua', 'work_ua'));

alter table public.job_board_accounts drop constraint if exists job_board_accounts_status_check;
alter table public.job_board_accounts add constraint job_board_accounts_status_check
  check (status in ('active', 'error', 'auth_error', 'blocked'));

alter table public.job_board_accounts
  add column if not exists cursor_id  bigint,
  add column if not exists recheck_at timestamptz,
  add column if not exists quota      jsonb check (quota is null or jsonb_typeof(quota) = 'object'),
  add column if not exists quota_at   timestamptz;
comment on column public.job_board_accounts.cursor_id is 'Work.ua: id останнього імпортованого відгуку (для запиту лише нових).';
comment on column public.job_board_accounts.quota is 'Work.ua: {"publications":[{id,total}],"contacts":[{region,in_stock,expire_date}]}';

grant select (quota, quota_at) on public.job_board_accounts to authenticated;

-- Як кандидат прийшов: send — надіслав резюме, phonecall — відкрив телефон, messenger — написав у чат
alter table public.job_board_applies
  add column if not exists kind text check (kind is null or kind in ('send', 'phonecall', 'messenger')),
  add column if not exists external_candidate_id bigint;
create index if not exists ix_job_board_applies_ext_candidate
  on public.job_board_applies (account_id, external_candidate_id) where external_candidate_id is not null;
