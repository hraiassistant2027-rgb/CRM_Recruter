-- Третя категорія вакансій: ІТР
\set QUIET on
set client_min_messages = notice;
\echo '--- Категорія ІТР'
reset role;
insert into public.vacancies (id, title, recruiter_id, pipeline_id, category, workspace_id)
select '47000000-0000-0000-0000-000000000001', 'Інженер ПТВ (тест ІТР)', '00000000-0000-0000-0000-0000000000a2', id, 'itr',
       'a1000000-0000-0000-0000-000000000001' from public.pipelines where is_default;
select tst.ok((select category from public.vacancies where id = '47000000-0000-0000-0000-000000000001') = 'itr', 'вакансію можна зберегти як ІТР');
select tst.ok(exists (select 1 from public.vacancy_hidden_stages h join public.pipeline_stages s on s.id = h.stage_id
                      where h.vacancy_id = '47000000-0000-0000-0000-000000000001' and s.code = 'medical_docs'),
              'ІТР-вакансія отримала шаблон етапів (як офісні)');
insert into public.candidates (id, full_name, owner_id, workspace_id) values
  ('47000000-0000-0000-0000-000000000011', 'Тест Інженер ІТР', '00000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000001');
insert into public.applications (candidate_id, vacancy_id, recruiter_id, stage_id)
select '47000000-0000-0000-0000-000000000011', '47000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', s.id
from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id and p.is_default where s.code = 'new';
select tst.ok((select category from public.candidates where id = '47000000-0000-0000-0000-000000000011') = 'itr',
              'кандидат отримав категорію ІТР від вакансії');
select tst.ok(exists (select 1 from public.search_candidates(p_category => 'itr') where id = '47000000-0000-0000-0000-000000000011')
              and not exists (select 1 from public.search_candidates(p_category => 'office') where id = '47000000-0000-0000-0000-000000000011'),
              'фільтр бази кандидатів за ІТР');
select tst.ok((public.analytics_report(current_date - 30, current_date + 1, p_category => 'itr') -> 'kpi' ->> 'applications')::int >= 1,
              'аналітика рахує ІТР окремо');
do $$ begin
  insert into public.vacancies (title, recruiter_id, pipeline_id, category, workspace_id)
  select 'x', '00000000-0000-0000-0000-0000000000a2', id, 'other', 'a1000000-0000-0000-0000-000000000001' from public.pipelines where is_default;
  raise exception 'невідома категорія пройшла';
exception when check_violation then null;
end $$;
select tst.ok(true, 'невідома категорія відхиляється');
