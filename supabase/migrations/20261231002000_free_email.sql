-- =====================================================================
-- «Комунікації»: лист на будь-яку адресу, не лише кандидату.
-- Такий лист не прив'язаний до кандидата (candidate_id = null) і видно
-- його лише автору (або власнику скриньки) та Супер адміністратору.
-- =====================================================================
alter table public.email_messages alter column candidate_id drop not null;

drop policy email_messages_insert on public.email_messages;
create policy email_messages_insert on public.email_messages for insert to authenticated
  with check (
    (select app.has_permission('email.send')) and direction = 'out' and status in ('draft', 'queued')
    and sent_by = (select auth.uid())
    and (candidate_id is null or app.can_read_candidate_id(candidate_id))
  );

alter policy email_messages_select on public.email_messages using (
  (select app.is_super_admin())
  or ((select app.has_permission('email.read'))
      and (candidate_id is null
           or exists (select 1 from public.candidates c where c.id = email_messages.candidate_id and c.deleted_at is null))
      and (sent_by = (select auth.uid()) or app.owns_email_account(account_id)))
);
