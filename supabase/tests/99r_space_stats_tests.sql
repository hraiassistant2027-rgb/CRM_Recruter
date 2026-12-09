-- Статистика лише свого простору: рекрутер KAN не бачить показників і рекрутерів HomeHub
\set QUIET on
set client_min_messages = notice;
\echo '--- 49. Статистика лише свого простору'
update public.vacancies set recruiter_id = '00000000-0000-0000-0000-0000000000a6', status = 'open'
where id = '99000000-0000-0000-0000-000000000002';

set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok(not exists (select 1 from jsonb_array_elements(public.hr_kpis(current_date - 30, current_date) -> 'recruiters') r
                          where r ->> 'id' = '00000000-0000-0000-0000-0000000000a6'), 'у показниках HR рекрутера KAN немає рекрутерів HomeHub');
select tst.ok(not exists (select 1 from jsonb_array_elements(public.analytics_report(current_date - 30, current_date) -> 'recruiters') r
                          where r ->> 'id' = '00000000-0000-0000-0000-0000000000a6'), 'в аналітиці рекрутера KAN немає рекрутерів HomeHub');
select tst.ok(not exists (select 1 from jsonb_array_elements(public.dashboard_overview(null, null, null) -> 'open_vacancies') v
                          where v ->> 'id' = '99000000-0000-0000-0000-000000000002'), 'на дашборді KAN немає вакансій HomeHub');
select set_config('request.headers', '{"x-workspace":"homehub"}', false);
select tst.ok(jsonb_array_length(public.hr_kpis(current_date - 30, current_date) -> 'recruiters') = 0, 'підмінений заголовок HomeHub — показників немає');

select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select tst.ok(exists (select 1 from jsonb_array_elements(public.hr_kpis(current_date - 30, current_date) -> 'recruiters') r
                      where r ->> 'id' = '00000000-0000-0000-0000-0000000000a6'), 'адміністратор у HomeHub бачить рекрутерів HomeHub');
select set_config('request.headers', '', false);
reset role;
\echo '=== Тести статистики простору пройдено ==='
