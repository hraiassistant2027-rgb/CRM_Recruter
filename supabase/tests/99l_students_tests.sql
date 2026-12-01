-- База студентів
\set QUIET on
set client_min_messages = notice;
\echo '--- 41. Студенти'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
insert into public.students (full_name, university, course, graduation_year, interest) values ('Студент Тестовий', 'knuba', 3, 2028, 'practice');
select tst.ok((select count(*) from public.students where full_name = 'Студент Тестовий') = 1, 'рекрутер додав студента');
select tst.blocked($$insert into public.students (full_name, course) values ('Х', 9)$$, 'невірні дані не зберігаються');
select set_config('request.headers', '{"x-workspace":"homehub"}', false);
select tst.ok((select count(*) from public.students where full_name = 'Студент Тестовий') = 0, 'HomeHub не бачить студентів KAN');
select set_config('request.headers', '', false);
reset role;
delete from public.students;
\echo '=== Тести студентів пройдено ==='
