-- Робочий стіл рекрутера
\set QUIET on
set client_min_messages = notice;
\echo '--- 43. Робочий стіл рекрутера'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok(jsonb_typeof(public.recruiter_desk()) = 'object', 'стіл рекрутера повертає дані');
select tst.ok(jsonb_array_length(public.recruiter_desk() -> 'funnel' -> 'steps') = 5, 'воронка рекрутера з 5 кроків');
select tst.ok(jsonb_array_length(public.recruiter_desk() -> 'closing') = 6, 'динаміка за 6 місяців');
select tst.ok((public.recruiter_desk() -> 'kpi' ->> 'active_vacancies')::int =
  (select count(*) from public.vacancies where recruiter_id = '00000000-0000-0000-0000-0000000000a2' and status in ('open', 'on_hold') and deleted_at is null), 'лічильник моїх вакансій');
select set_config('request.headers', '', false);
reset role;


\echo '--- 44. Показники HR: офери і закриті вакансії з етапів воронки'
create temp table kpi_app as
  select a.id from public.applications a join public.pipeline_stages s on s.id = a.stage_id
  join public.vacancies v on v.id = a.vacancy_id
  where a.deleted_at is null and s.kind = 'open' and v.workspace_id = (select id from public.workspaces where code = 'kan') limit 1;
grant select on kpi_app to authenticated;
-- переносимо напряму (без перевірок етапів), історію пишемо вручну
set session_replication_role = replica;
update public.applications set stage_id = (select id from public.pipeline_stages where pipeline_id = (select id from public.pipelines where is_default) and contact_kind = 'offer' limit 1), stage_changed_at = now()
  where id = (select id from kpi_app);
insert into public.application_stage_history (application_id, to_stage_id)
  select id, (select id from public.pipeline_stages where pipeline_id = (select id from public.pipelines where is_default) and contact_kind = 'offer' limit 1) from kpi_app;
set session_replication_role = origin;
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok((public.hr_kpis(current_date - 30, current_date) -> 'offers' ->> 'made')::int >= 1, 'перенесення на етап «Офер» рахується як офер');
reset role;
set session_replication_role = replica;
update public.applications set stage_id = (select id from public.pipeline_stages where pipeline_id = (select id from public.pipelines where is_default) and kind = 'hired' limit 1), hired_at = now(), stage_changed_at = now()
  where id = (select id from kpi_app);
set session_replication_role = origin;
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok((public.hr_kpis(current_date - 30, current_date) ->> 'closed_vacancies')::int >= 1, 'вихід на роботу («Працевлаштований») = закрита вакансія');
select tst.ok((public.hr_kpis(current_date - 30, current_date) -> 'offers' ->> 'accepted')::int >= 1, 'працевлаштований — офер прийнято');
select tst.ok(public.hr_kpis(current_date - 30, current_date) ->> 'time_to_fill' is not null, 'Time to fill рахується від відкриття вакансії до виходу на роботу');
select set_config('request.headers', '', false);
reset role;
\echo '=== Тести робочого столу пройдено ==='
