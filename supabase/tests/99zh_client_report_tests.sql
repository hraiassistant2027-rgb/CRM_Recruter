-- «Звіт замовнику»: лист прив'язаний до вакансії, адреса замовника в картці вакансії
\set QUIET on
set client_min_messages = notice;
\echo '--- 53. Звіт замовнику з вакансії'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2');
insert into public.email_messages (id, candidate_id, vacancy_id, client_report, attachments, direction, status, subject, to_emails, sent_by)
values ('99ef0000-0000-0000-0000-000000000001', null, '20000000-0000-0000-0000-000000000001', true,
        '[{"name": "Іваненко — резюме.pdf", "size": 1000}]', 'out', 'queued', 'Звіт по вакансії', '{boss@example.test}',
        '00000000-0000-0000-0000-0000000000a2');
select tst.ok((select count(*) from public.email_messages where vacancy_id = '20000000-0000-0000-0000-000000000001' and client_report) = 1,
              'рекрутер бачить свій звіт замовнику у вакансії');
select tst.blocked($$insert into public.email_messages (candidate_id, vacancy_id, client_report, attachments, direction, status, subject, to_emails, sent_by)
  values (null, '20000000-0000-0000-0000-000000000001', true, '{"a": 1}', 'out', 'queued', 'Х', '{boss@example.test}', '00000000-0000-0000-0000-0000000000a2')$$,
  'вкладення — лише список');
select tst.ok(tst.rows($$update public.vacancies set client_emails = 'boss@example.test' where id = '20000000-0000-0000-0000-000000000001'$$) = 1,
              'рекрутер записує email замовника у свою вакансію');
select tst.ok(tst.rows($$update public.vacancies set client_emails = 'x@example.test' where id = '20000000-0000-0000-0000-000000000002'$$) = 0,
              'у чужу вакансію email замовника не записати');
select tst.login('00000000-0000-0000-0000-0000000000a3');
select tst.ok((select count(*) from public.email_messages where id = '99ef0000-0000-0000-0000-000000000001') = 0,
              'інший рекрутер чужого звіту не бачить');
reset role;
delete from public.email_messages where id = '99ef0000-0000-0000-0000-000000000001';
update public.vacancies set client_emails = null where id = '20000000-0000-0000-0000-000000000001';
\echo '=== Тести звіту замовнику пройдено ==='
