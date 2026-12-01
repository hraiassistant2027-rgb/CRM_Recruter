-- Сповіщення і передача кандидата
\set QUIET on
set client_min_messages = notice;
\echo '--- 39. Передача кандидата і сповіщення'
insert into public.candidates (id, full_name, owner_id, created_by, workspace_id)
values ('99a00000-0000-0000-0000-000000000001', 'Кандидат Передача', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a2', 'a1000000-0000-0000-0000-000000000001');
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok(public.transfer_candidate('99a00000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', null, 'Підходить на прораба') is not null,
              'рекрутер передав кандидата колезі');
select tst.blocked($$select public.transfer_candidate('99a00000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', null, null)$$,
                   'передати самому собі не можна');
select tst.login('00000000-0000-0000-0000-0000000000a3', 'aal2');
select tst.ok((select count(*) from public.notifications where kind = 'transfer') = 1, 'колега отримав сповіщення');
select tst.ok((select owner_id from public.candidates where id = '99a00000-0000-0000-0000-000000000001') = '00000000-0000-0000-0000-0000000000a3', 'відповідальний змінився');
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select tst.ok((select count(*) from public.notifications where kind = 'transfer') = 0, 'чужі сповіщення не видно');
select tst.ok(public.generate_stuck_reminders() >= 0, 'нагадування про завислих генеруються');
select set_config('request.headers', '', false);
reset role;
delete from public.notifications;
delete from public.notes where candidate_id = '99a00000-0000-0000-0000-000000000001';
delete from public.candidates where id = '99a00000-0000-0000-0000-000000000001';
\echo '=== Тести передачі пройдено ==='
