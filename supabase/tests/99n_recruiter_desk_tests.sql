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
\echo '=== Тести робочого столу пройдено ==='
