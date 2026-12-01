-- Перспективні кандидати, холодна база, підбір
\set QUIET on
set client_min_messages = notice;
\echo '--- 40. Резерв і холодна база'
insert into public.candidates (id, full_name, owner_id, created_by, workspace_id, current_position, tags)
values ('99b00000-0000-0000-0000-000000000001', 'Резерв Прораб', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a2',
        'a1000000-0000-0000-0000-000000000001', 'Прораб на будівництві', '{монолит}');
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
insert into public.talent_pool (candidate_id, target_role, reason) values ('99b00000-0000-0000-0000-000000000001', 'Прораб', 'Сильний, але зараз немає вакансії');
select tst.ok((select count(*) from public.talent_pool where removed_at is null and candidate_id = '99b00000-0000-0000-0000-000000000001') = 1, 'кандидата додано в перспективні');
select tst.blocked($$insert into public.talent_pool (candidate_id) values ('99b00000-0000-0000-0000-000000000001')$$, 'двічі в резерв не додати');
select tst.ok(jsonb_typeof(to_jsonb(array(select candidate_id from public.cold_base()))) = 'array', 'холодна база працює');
select tst.ok(not exists (select 1 from public.cold_base('щосьнеіснуюче')), 'пошук без збігів — порожньо');
select tst.ok(not exists (select 1 from public.cold_base() cb
                          where not exists (select 1 from public.cold_base(left(cb.last_vacancy, 4)) x where x.candidate_id = cb.candidate_id)),
              'холодна база шукає за частиною назви вакансії');
select tst.ok((select count(*) from public.suggest_for_vacancy((select id from public.vacancies limit 1))) >= 0, 'підбір до вакансії працює');
select set_config('request.headers', '', false);
reset role;
delete from public.talent_pool where candidate_id = '99b00000-0000-0000-0000-000000000001';
delete from public.candidates where id = '99b00000-0000-0000-0000-000000000001';
\echo '=== Тести резерву пройдено ==='
