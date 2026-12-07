-- Показники HR на дашборді окремо для робочих / офісних
\set QUIET on
set client_min_messages = notice;
\echo '--- 46. Показники HR за категорією'
reset role;
insert into public.vacancies (id, title, recruiter_id, pipeline_id, category, opened_at, workspace_id)
select '46000000-0000-0000-0000-000000000001', 'Арматурник (тест дашборда)', '00000000-0000-0000-0000-0000000000a2', id, 'worker', current_date - 3,
       'a1000000-0000-0000-0000-000000000001' from public.pipelines where is_default;
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok(exists (select 1 from jsonb_array_elements(public.hr_kpis(current_date - 30, current_date, 'worker') -> 'no_candidates') e
                      where e->>'id' = '46000000-0000-0000-0000-000000000001'), 'робоча вакансія — у ризиках робочих');
select tst.ok(not exists (select 1 from jsonb_array_elements(public.hr_kpis(current_date - 30, current_date, 'office') -> 'no_candidates') e
                          where e->>'id' = '46000000-0000-0000-0000-000000000001'), 'і не в ризиках офісних');
select tst.ok((public.hr_kpis(current_date - 30, current_date) -> 'headcount' ->> 'needed')::int
              = (public.hr_kpis(current_date - 30, current_date, 'worker') -> 'headcount' ->> 'needed')::int
              + (public.hr_kpis(current_date - 30, current_date, 'office') -> 'headcount' ->> 'needed')::int,
              'усі = робочі + офісні');
select set_config('request.headers', '', false);
reset role;
\echo '=== Тести показників HR за категорією пройдено ==='
