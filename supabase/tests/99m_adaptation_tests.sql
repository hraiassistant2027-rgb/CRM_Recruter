-- Адаптація: анкети після працевлаштування
\set QUIET on
set client_min_messages = notice;
\echo '--- 42. Адаптація'
select tst.ok((select count(*) from public.adaptation_questions) >= 10, 'типові питання анкети створено');
-- Працевлаштування: беремо будь-який відгук і ставимо дату найму напряму (як тригер етапу)
create temp table _app as select id from public.applications where hired_at is null and deleted_at is null limit 1;
alter table public.applications disable trigger user;
alter table public.applications enable trigger trg_applications_adaptation;
update public.applications set hired_at = now() where id = (select id from _app);
alter table public.applications enable trigger user;
select tst.ok((select count(*) from public.adaptation_surveys where application_id = (select id from _app)) = 3, 'після найму заплановано 3 анкети (30, 60, 90 днів)');
select tst.ok((select min(due_on) from public.adaptation_surveys where application_id = (select id from _app)) between current_date + 29 and current_date + 31, 'перша анкета — через 30 днів');
select tst.ok((select length(min(token)) from public.adaptation_surveys) = 64, 'у кожної анкети є секретне посилання');
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.blocked($$insert into public.adaptation_surveys (workspace_id, application_id, candidate_id, round, due_on) select workspace_id, application_id, candidate_id, 1, current_date from public.adaptation_surveys limit 1$$, 'анкети вручну не створюються');
select set_config('request.headers', '', false);
reset role;
alter table public.applications disable trigger user;
update public.applications set hired_at = null where id = (select id from _app);
alter table public.applications enable trigger user;
delete from public.adaptation_surveys;
\echo '=== Тести адаптації пройдено ==='
