-- Ризики: вакансії без кандидатів — дні від останнього руху по кандидатах
\set QUIET on
set client_min_messages = notice;
\echo '--- 45. Вакансії під ризиком'
reset role;
insert into public.vacancies (id, title, recruiter_id, pipeline_id, opened_at, workspace_id)
select '45000000-0000-0000-0000-000000000001', 'Ризик: без кандидатів 5 дн.', '00000000-0000-0000-0000-0000000000a2', id, current_date - 20,
       'a1000000-0000-0000-0000-000000000001' from public.pipelines where is_default;
insert into public.vacancies (id, title, recruiter_id, pipeline_id, opened_at, workspace_id)
select '45000000-0000-0000-0000-000000000002', 'Ризик: порожня 12 дн.', '00000000-0000-0000-0000-0000000000a2', id, current_date - 12,
       'a1000000-0000-0000-0000-000000000001' from public.pipelines where is_default;
insert into public.candidates (id, full_name, owner_id, workspace_id) values
  ('45000000-0000-0000-0000-000000000011', 'Ризик Тест Відмова', '00000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000001');
insert into public.applications (id, candidate_id, vacancy_id, recruiter_id, stage_id, rejection_reason_id)
select '45000000-0000-0000-0000-000000000021', '45000000-0000-0000-0000-000000000011', '45000000-0000-0000-0000-000000000001',
       '00000000-0000-0000-0000-0000000000a2', s.id, (select id from public.rejection_reasons limit 1)
from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id and p.is_default where s.code = 'rejected';
update public.applications set created_at = now() - interval '10 days', stage_changed_at = now() - interval '5 days',
       closed_at = now() - interval '5 days' where id = '45000000-0000-0000-0000-000000000021';

set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok((select (e->>'days')::int from jsonb_array_elements(public.hr_kpis(current_date - 30, current_date) -> 'no_candidates') e
               where e->>'id' = '45000000-0000-0000-0000-000000000001') = 5,
              'без кандидатів — від останнього руху (відмова 5 дн. тому), а не від відкриття');
select tst.ok((select (e->>'days')::int from jsonb_array_elements(public.hr_kpis(current_date - 30, current_date) -> 'no_candidates') e
               where e->>'id' = '45000000-0000-0000-0000-000000000002') = 12,
              'кандидатів не було — від відкриття вакансії');
select set_config('request.headers', '', false);
reset role;
\echo '=== Тести ризиків пройдено ==='
