-- Навчання: редагування командою, матеріали, план на пів року
\set QUIET on
set client_min_messages = notice;
\echo '--- Редагування, матеріали, план'
insert into public.learning_events (id, title, url, starts_on, origin, created_by)
values ('4b000000-0000-0000-0000-000000000001', 'Курс HR-аналітики', 'https://plan.test/course', current_date + 30, 'auto', null);

set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2');
select tst.ok(tst.rows($$update public.learning_events set price = '3 000 грн', origin = 'manual', created_by = auth.uid() where id = '4b000000-0000-0000-0000-000000000001' returning 1$$) = 1,
              'колега виправляє дані курсу з автопошуку');
select tst.ok((select origin = 'auto' and created_by is null and price = '3 000 грн' from public.learning_events where id = '4b000000-0000-0000-0000-000000000001'),
              'походження і автор заходу не змінюються при редагуванні');

insert into public.learning_materials (id, event_id, title, url) values
  ('4b100000-0000-0000-0000-000000000001', '4b000000-0000-0000-0000-000000000001', 'Презентація з курсу', 'https://plan.test/slides');
select tst.blocked($$insert into public.learning_materials (event_id, title) values ('4b000000-0000-0000-0000-000000000001', 'Порожній')$$,
                   'матеріал — посилання або файл');
select tst.blocked($$insert into public.learning_materials (event_id, title, url, created_by) values ('4b000000-0000-0000-0000-000000000001', 'Чужий', 'https://plan.test/x', '00000000-0000-0000-0000-0000000000a3')$$,
                   'матеріал не можна додати від імені колеги');
insert into public.learning_marks (user_id, event_id, status) values (auth.uid(), '4b000000-0000-0000-0000-000000000001', 'picked');

select tst.login('00000000-0000-0000-0000-0000000000a3');
select tst.ok((select count(*) from public.learning_materials where event_id = '4b000000-0000-0000-0000-000000000001') = 1, 'колега бачить матеріали курсу');
select tst.ok(tst.rows($$delete from public.learning_materials where id = '4b100000-0000-0000-0000-000000000001' returning 1$$) = 0,
              'чужий матеріал колега не видаляє');
select tst.ok((select count(*) from public.learning_plan() where event_id = '4b000000-0000-0000-0000-000000000001') = 1,
              'у плані команди видно, хто йде на курс');
select tst.ok((select count(*) from public.learning_marks where event_id = '4b000000-0000-0000-0000-000000000001') = 0,
              'самі відмітки колег лишаються особистими');

select tst.login('00000000-0000-0000-0000-0000000000a2');
select tst.ok(tst.rows($$delete from public.learning_materials where id = '4b100000-0000-0000-0000-000000000001' returning 1$$) = 1, 'свій матеріал можна видалити');

select tst.login('00000000-0000-0000-0000-0000000000a6');
select tst.ok((select count(*) from public.learning_plan()) = 0, 'неактивний не бачить план');
reset role;
