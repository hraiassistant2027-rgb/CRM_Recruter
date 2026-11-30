-- Ключові показники HR
\set QUIET on
set client_min_messages = notice;
\echo '--- 37. Показники HR'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok(public.hr_kpis(current_date - 30, current_date) ? 'hires', 'показники рахуються');
select tst.ok((public.hr_kpis(current_date - 365, current_date) ->> 'new_candidates')::int >= 1, 'нові кандидати за рік є');
select tst.ok(jsonb_typeof(public.hr_kpis(current_date - 30, current_date) -> 'recruiters') = 'array', 'рекрутери');
select tst.ok(jsonb_typeof(public.hr_kpis(current_date - 30, current_date) -> 'stuck') = 'array', 'кандидати, що зависли');
select set_config('request.headers', '', false);
reset role;
\echo '=== Тести показників HR пройдено ==='
