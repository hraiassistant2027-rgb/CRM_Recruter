-- Лист на довільну адресу (без кандидата): бачить лише автор і Супер адміністратор
\set QUIET on
set client_min_messages = notice;
\echo '--- 52. Листи на будь-яку адресу'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2');
insert into public.email_messages (id, candidate_id, direction, status, subject, to_emails, sent_by)
values ('99ee0000-0000-0000-0000-000000000001', null, 'out', 'queued', 'Лист партнеру', '{partner@example.test}', '00000000-0000-0000-0000-0000000000a2');
select tst.ok((select count(*) from public.email_messages where id = '99ee0000-0000-0000-0000-000000000001') = 1,
              'автор бачить свій лист без кандидата');
select tst.login('00000000-0000-0000-0000-0000000000a3');
select tst.ok((select count(*) from public.email_messages where id = '99ee0000-0000-0000-0000-000000000001') = 0,
              'інший рекрутер чужого листа без кандидата не бачить');
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select tst.ok((select count(*) from public.email_messages where id = '99ee0000-0000-0000-0000-000000000001') = 1,
              'Супер адміністратор бачить лист без кандидата');
reset role;
delete from public.email_messages where id = '99ee0000-0000-0000-0000-000000000001';
\echo '=== Тести листів на будь-яку адресу пройдено ==='
