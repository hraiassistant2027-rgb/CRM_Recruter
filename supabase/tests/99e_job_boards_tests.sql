-- Сайти вакансій: пароль недоступний браузеру, простори розділені
\set QUIET on
set client_min_messages = notice;
\echo '--- 34. Сайти вакансій (robota.ua)'
insert into public.job_board_accounts (workspace_id, label, login, password_encrypted)
  values ('a1000000-0000-0000-0000-000000000001', 'KAN основний', 'hr@kan.test', '\x01'::bytea),
         ('a1000000-0000-0000-0000-000000000002', 'HomeHub', 'hr@homehub.test', '\x02'::bytea);
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a1');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok((select count(*) from public.job_board_accounts) = 1, 'адміністратор бачить кабінети лише свого простору');
select tst.blocked($$select password_encrypted from public.job_board_accounts$$, 'пароль браузеру недоступний');
select tst.blocked($$select token_encrypted from public.job_board_accounts$$, 'токен браузеру недоступний');
select tst.blocked($$insert into public.job_board_accounts (label, login, password_encrypted) values ('x', 'x@x.test', '\x00')$$, 'додати кабінет можна лише через сервер');
select tst.login('00000000-0000-0000-0000-0000000000a2');
select tst.ok((select count(*) from public.job_board_accounts) = 0, 'рекрутер не бачить кабінети роботодавця');
select set_config('request.headers', '', false);
reset role;
delete from public.job_board_accounts;

-- Work.ua: другий провайдер, статуси зупинки, залишки видно адміністратору, пароль — ні
insert into public.job_board_accounts (workspace_id, provider, label, login, password_encrypted, status, quota)
  values ('a1000000-0000-0000-0000-000000000001', 'work_ua', 'Канбуд', 'crm@kanbud.test', '\x01'::bytea, 'auth_error',
          '{"publications":[{"id":"standart_job","total":3}],"contacts":[]}'),
         ('a1000000-0000-0000-0000-000000000002', 'work_ua', 'ЖК Республіка', 'crm@respublika.test', '\x02'::bytea, 'blocked', null);
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a1');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok((select count(*) from public.job_board_accounts where provider = 'work_ua') = 1, 'Work.ua: кабінети лише свого простору');
select tst.ok((select quota->'publications'->0->>'total' from public.job_board_accounts) = '3', 'Work.ua: залишок публікацій видно адміністратору');
select tst.blocked($$select password_encrypted from public.job_board_accounts where provider = 'work_ua'$$, 'Work.ua: пароль браузеру недоступний');
select set_config('request.headers', '', false);
reset role;
do $$ begin
  insert into public.job_board_accounts (workspace_id, provider, label, login, password_encrypted)
    values ('a1000000-0000-0000-0000-000000000001', 'olx', 'x', 'x@x.test', '\x00');
  raise exception 'невідомий сайт мав бути відхилений';
exception when check_violation then raise notice 'OK (заблоковано): невідомий сайт не приймається';
end $$;
insert into public.job_board_applies (account_id, external_id, external_vacancy_id, workspace_id, kind, external_candidate_id)
  select id, 501, 77, workspace_id, 'phonecall', 9001 from public.job_board_accounts where login = 'crm@kanbud.test';
select tst.ok((select kind from public.job_board_applies where external_id = 501) = 'phonecall', 'Work.ua: тип відгуку зберігається');
insert into public.job_board_applies (account_id, external_id, external_vacancy_id, workspace_id, kind)
  select id, 501, 77, workspace_id, 'send' from public.job_board_accounts where login = 'crm@kanbud.test';
select tst.ok((select count(*) from public.job_board_applies where external_id = 501) = 2, 'Work.ua: однаковий номер у різних видів відгуків — два різні відгуки');
delete from public.job_board_accounts;
\echo '=== Тести сайтів вакансій пройдено ==='
