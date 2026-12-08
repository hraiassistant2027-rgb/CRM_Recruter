-- Персональні задачі: власник бачить і змінює лише свої
\set QUIET on
set client_min_messages = notice;
\echo '--- 47. Мої задачі'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
insert into public.recruiter_tasks (id, body, due_date, due_at, remind_at)
values ('47000000-0000-0000-0000-000000000001', 'Передзвонити кандидату', '2026-12-10', '2026-12-10 10:00+02', '2026-12-10 09:45+02');
select tst.ok((select owner_id from public.recruiter_tasks where id = '47000000-0000-0000-0000-000000000001') = '00000000-0000-0000-0000-0000000000a2',
              'власник задачі — автор');
select tst.blocked($$insert into public.recruiter_tasks (body, owner_id) values ('чужа', '00000000-0000-0000-0000-0000000000a3')$$,
                   'не можна створити задачу іншому');
-- Інший рекрутер і навіть старший рекрутер (адміністратор) не бачать чужих задач
select tst.login('00000000-0000-0000-0000-0000000000a3', 'aal2');
select tst.ok((select count(*) from public.recruiter_tasks) = 0, 'інший рекрутер не бачить задачу');
update public.recruiter_tasks set body = 'зламано' where id = '47000000-0000-0000-0000-000000000001';
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select tst.ok((select count(*) from public.recruiter_tasks) = 0, 'адміністратор не бачить чужі задачі');
delete from public.recruiter_tasks;
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select tst.ok((select body from public.recruiter_tasks where id = '47000000-0000-0000-0000-000000000001') = 'Передзвонити кандидату',
              'чужі не змінили і не видалили задачу');
reset role;
\echo '=== Тести «Моїх задач» пройдено ==='
