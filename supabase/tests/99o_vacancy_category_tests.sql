-- Категорії вакансій: робочі спеціальності / офісні
\set QUIET on
set client_min_messages = notice;
\echo '--- 45. Категорії вакансій'
reset role;
select tst.ok((select count(*) from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id and p.is_default
               where s.code = 'medical_docs' and s.kind = 'open') = 1, 'є етап «Медогляд і документи»');
select tst.ok(exists (select 1 from public.category_hidden_stages ch join public.pipeline_stages s on s.id = ch.stage_id
                      where ch.category = 'office' and s.code = 'medical_docs'), 'офісним вакансіям медогляд вимкнено в шаблоні');
-- Стартові поля (w_*) прибрав тест конструктора; повертаємо одне для перевірок
insert into public.fields (entity_id, code, name, type, options, category)
select id, 'w_grade', 'Розряд', 'select', '["1","2","3"]', 'worker' from public.entities where code = 'candidates'
on conflict (entity_id, code) do nothing;

insert into public.vacancies (id, title, recruiter_id, pipeline_id, category, workspace_id)
select '44000000-0000-0000-0000-000000000001', 'Монтажник (тест категорій)', '00000000-0000-0000-0000-0000000000a2', id, 'worker',
       'a1000000-0000-0000-0000-000000000001' from public.pipelines where is_default;
insert into public.vacancies (id, title, recruiter_id, pipeline_id, workspace_id)
select '44000000-0000-0000-0000-000000000002', 'Бухгалтер (тест категорій)', '00000000-0000-0000-0000-0000000000a2', id,
       'a1000000-0000-0000-0000-000000000001' from public.pipelines where is_default;
select tst.ok((select category from public.vacancies where id = '44000000-0000-0000-0000-000000000002') = 'office', 'за замовчуванням — офісна');
select tst.ok((select array_agg(s.code order by s.code) from public.vacancy_hidden_stages h join public.pipeline_stages s on s.id = h.stage_id
               where h.vacancy_id = '44000000-0000-0000-0000-000000000001') = array['repeat_interview', 'resume_processed'],
              'робоча вакансія отримала коротку воронку з шаблону');
select tst.ok((select array_agg(s.code) from public.vacancy_hidden_stages h join public.pipeline_stages s on s.id = h.stage_id
               where h.vacancy_id = '44000000-0000-0000-0000-000000000002') = array['medical_docs'],
              'офісна вакансія — без медогляду');

insert into public.candidates (id, full_name, owner_id, workspace_id) values
  ('44000000-0000-0000-0000-000000000011', 'Категорія Тест Робочий', '00000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000001');
insert into public.applications (candidate_id, vacancy_id, recruiter_id, stage_id)
select '44000000-0000-0000-0000-000000000011', '44000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', s.id
from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id and p.is_default where s.code = 'new';
select tst.ok((select category from public.candidates where id = '44000000-0000-0000-0000-000000000011') = 'worker',
              'кандидат отримав категорію першої вакансії');

-- Зміна категорії перебудовує набір етапів
update public.vacancies set category = 'office' where id = '44000000-0000-0000-0000-000000000001';
select tst.ok((select array_agg(s.code) from public.vacancy_hidden_stages h join public.pipeline_stages s on s.id = h.stage_id
               where h.vacancy_id = '44000000-0000-0000-0000-000000000001') = array['medical_docs'], 'зміна категорії — етапи з нового шаблону');
update public.vacancies set category = 'worker' where id = '44000000-0000-0000-0000-000000000001';

set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok(exists (select 1 from public.search_candidates(p_category => 'worker') where id = '44000000-0000-0000-0000-000000000011')
              and not exists (select 1 from public.search_candidates(p_category => 'office') where id = '44000000-0000-0000-0000-000000000011'),
              'пошук кандидатів за категорією');
select tst.ok((public.analytics_report(current_date - 30, current_date + 1, p_category => 'worker') -> 'kpi' ->> 'applications')::int >= 1,
              'аналітика по робочих бачить відгук');
select tst.ok(public.analytics_report(current_date - 30, current_date + 1, p_category => 'worker') -> 'kpi' ? 'no_show',
              'показник «не вийшли на роботу»');
select tst.ok(not exists (select 1 from jsonb_array_elements(public.analytics_report(current_date - 30, current_date + 1, p_category => 'office') -> 'funnel') e
                          where e ->> 'name' = 'Медогляд і документи'), 'воронка офісних — без медогляду');
select tst.ok(exists (select 1 from jsonb_array_elements(public.analytics_report(current_date - 30, current_date + 1, p_category => 'worker') -> 'funnel') e
                      where e ->> 'name' = 'Медогляд і документи'), 'воронка робочих — з медоглядом');
select public.builder_set_field_category((select id from public.fields where code = 'w_grade'), null);
select tst.ok((select category from public.fields where code = 'w_grade') is null, 'поле можна зробити спільним');
select tst.blocked($$select public.builder_set_field_category((select id from public.fields where code = 'w_grade'), 'other')$$, 'невідома категорія відхиляється');
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select tst.blocked($$insert into public.category_hidden_stages (category, stage_id)
  select 'worker', id from public.pipeline_stages where code = 'polygraph'$$, 'рекрутер не змінює шаблон етапів');
select tst.blocked($$select public.builder_set_field_category((select id from public.fields where code = 'w_grade'), 'worker')$$, 'рекрутер не змінює поля');
select set_config('request.headers', '', false);
reset role;
\echo '=== Тести категорій пройдено ==='
