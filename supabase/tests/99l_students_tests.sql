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
insert into public.students (full_name, event, messenger, resume_url, consent_given, course_raw, submitted_at)
  values ('Студент Ярмарок', 'КНУБА, березень 2025', 'Telegram', 'https://drive.google.com/open?id=1', true, '2 курс магістратури', now());
select tst.ok((select event from public.students where full_name = 'Студент Ярмарок') = 'КНУБА, березень 2025', 'студент з ярмарку зберігається з подією');
select tst.blocked($$insert into public.students (full_name, resume_url) values ('Студент Х', 'javascript:alert(1)')$$, 'посилання на резюме лише http(s)');
select set_config('request.headers', '{"x-workspace":"homehub"}', false);
select tst.ok((select count(*) from public.students where full_name = 'Студент Тестовий') = 0, 'HomeHub не бачить студентів KAN');
select set_config('request.headers', '', false);
reset role;
delete from public.students;
\echo '=== Тести студентів пройдено ==='
