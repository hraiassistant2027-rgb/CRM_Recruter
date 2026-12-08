-- Нагадування про зустрічі: відповідь на нагадування бачить і змінює лише сам користувач
\set QUIET on
set client_min_messages = notice;
\echo '--- 48. Нагадування про зустрічі'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
insert into public.interview_reminders (interview_id, starts_at, dismissed_at)
select id, starts_at, now() from public.interviews where id = '61000000-0000-0000-0000-000000000001';
select tst.ok((select count(*) from public.interview_reminders) = 1, 'рекрутер закрив нагадування про свою зустріч');
select tst.blocked($$insert into public.interview_reminders (user_id, interview_id, starts_at)
                     values ('00000000-0000-0000-0000-0000000000a3', '61000000-0000-0000-0000-000000000001', now())$$,
                   'не можна змінити нагадування іншого користувача');
select tst.login('00000000-0000-0000-0000-0000000000a3', 'aal2');
select tst.ok((select count(*) from public.interview_reminders) = 0, 'інший рекрутер не бачить чужих відповідей');
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select tst.ok((select count(*) from public.interview_reminders) = 0, 'адміністратор не бачить чужих відповідей');
reset role;
\echo '=== Тести нагадувань про зустрічі пройдено ==='
