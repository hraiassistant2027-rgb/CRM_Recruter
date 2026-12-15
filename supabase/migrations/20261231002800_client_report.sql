-- =====================================================================
-- «Звіт замовнику» з вакансії: підсумок воронки + резюме вкладенням,
-- лист іде з Gmail рекрутера на адресу замовника.
-- =====================================================================

-- Адреса(и) замовника в картці вакансії — щоб не вводити щоразу
alter table public.vacancies
  add column if not exists client_emails text
  check (client_emails is null or length(client_emails) <= 500);
comment on column public.vacancies.client_emails is 'Email замовника (кілька — через кому) для «Звіту замовнику».';

-- Лист прив'язаний до вакансії; список вкладених файлів (назви, без самих файлів)
alter table public.email_messages
  add column if not exists vacancy_id uuid references public.vacancies(id) on delete set null,
  add column if not exists client_report boolean not null default false,
  add column if not exists attachments jsonb not null default '[]' check (jsonb_typeof(attachments) = 'array');
create index if not exists ix_email_messages_vacancy on public.email_messages (vacancy_id, created_at desc) where vacancy_id is not null;
comment on column public.email_messages.client_report is 'Звіт замовнику з вакансії (кнопка «Звіт замовнику»).';
comment on column public.email_messages.attachments is 'Вкладення: [{name, size, candidate_id, document_id}] — лише опис, файли в листі.';

-- Прив'язати лист можна лише до вакансії, яку користувач бачить
drop policy email_messages_insert on public.email_messages;
create policy email_messages_insert on public.email_messages for insert to authenticated
  with check (
    (select app.has_permission('email.send')) and direction = 'out' and status in ('draft', 'queued')
    and sent_by = (select auth.uid())
    and (candidate_id is null or app.can_read_candidate_id(candidate_id))
    and (vacancy_id is null or exists (select 1 from public.vacancies v where v.id = email_messages.vacancy_id))
  );
