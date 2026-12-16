-- Проєкти участі: вуз, учасники, матеріали
\set QUIET on
set client_min_messages = notice;
\echo '--- Проєкти участі'
insert into public.universities (id, name, short_name, created_by)
values ('4d000000-0000-4000-8000-000000000001', 'Тестовий університет', 'ТУ', '00000000-0000-0000-0000-0000000000a2');

set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2');
insert into public.growth_projects (id, title, university_id, starts_on, participant_ids, student_event)
values ('4d100000-0000-4000-8000-000000000001', 'День кар''єри ТУ', '4d000000-0000-4000-8000-000000000001', current_date - 10,
        array['00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3']::uuid[], 'ТУ, грудень 2026');
select tst.ok((select count(*) from public.growth_projects where university_id = '4d000000-0000-4000-8000-000000000001') = 1, 'проєкт прив''язано до вузу');
insert into public.learning_materials (project_id, title, url) values ('4d100000-0000-4000-8000-000000000001', 'Презентація для студентів', 'https://x.test/deck');
select tst.blocked($$insert into public.learning_materials (title, url) values ('Нічий', 'https://x.test/n')$$, 'матеріал має належати заходу або проєкту');
select tst.blocked($$insert into public.growth_projects (title, starts_on, ends_on) values ('Навпаки', current_date, current_date - 1)$$, 'кінець не раніше початку');
select tst.blocked($$insert into public.growth_projects (title, created_by) values ('Чужий', '00000000-0000-0000-0000-0000000000a3')$$, 'проєкт не створити від імені колеги');

select tst.login('00000000-0000-0000-0000-0000000000a3');
select tst.ok((select count(*) from public.learning_materials where project_id = '4d100000-0000-4000-8000-000000000001') = 1, 'колега бачить матеріали проєкту');
select tst.ok(tst.rows($$update public.growth_projects set summary = 'Зібрали 30 анкет' where id = '4d100000-0000-4000-8000-000000000001' returning 1$$) = 1, 'колега доповнює проєкт');
select tst.ok(tst.rows($$delete from public.growth_projects where id = '4d100000-0000-4000-8000-000000000001' returning 1$$) = 0, 'чужий проєкт колега не видаляє');

select tst.login('00000000-0000-0000-0000-0000000000a6');
select tst.ok((select count(*) from public.growth_projects) = 0, 'неактивний проєктів не бачить');

select tst.login('00000000-0000-0000-0000-0000000000a2');
select tst.ok(tst.rows($$delete from public.growth_projects where id = '4d100000-0000-4000-8000-000000000001' returning 1$$) = 1, 'автор видаляє проєкт');
select tst.ok((select count(*) from public.learning_materials where title = 'Презентація для студентів') = 0, 'матеріали видаляються разом із проєктом');
reset role;
