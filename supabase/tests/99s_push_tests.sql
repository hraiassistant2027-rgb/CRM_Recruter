-- Push-сповіщення: підписки бачить лише власник; розсилку забирає лише сервер з токеном; кожне нагадування — один раз
\set QUIET on
set client_min_messages = notice;
\echo '--- 50. Push-сповіщення'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select public.push_subscribe('https://push.example.test/a2', 'p256dh-key', 'auth-key', 'test');
select tst.ok((select count(*) from public.push_subscriptions) = 1, 'рекрутер підписав свій пристрій');
insert into public.recruiter_tasks (body, due_date, remind_at) values ('Передзвонити (push)', current_date, now() - interval '1 minute');
select tst.blocked($$select * from public.push_claim_due('x')$$, 'користувач не може забрати розсилку');
select tst.blocked($$select public.push_register_url('https://evil.test')$$, 'користувач не може змінити адресу розсилки');
select tst.login('00000000-0000-0000-0000-0000000000a3', 'aal2');
select tst.ok((select count(*) from public.push_subscriptions) = 0, 'інший рекрутер не бачить чужих підписок');
-- Пристрій перейшов до іншого користувача — підписка теж
select public.push_subscribe('https://push.example.test/shared', 'k', 'a', null);
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select public.push_subscribe('https://push.example.test/shared', 'k', 'a', null);
select tst.ok((select count(*) from public.push_subscriptions) = 2, 'спільний пристрій тепер у поточного користувача');
reset role;

set role service_role;
select tst.blocked($$select * from public.push_claim_due('wrong')$$, 'невірний токен — відмова');
-- Дзвінок через 4 хв: нагадування за 5 хв уже настало
insert into public.interviews (application_id, kind, starts_at, ends_at, organizer_id)
select application_id, 'call', now() + interval '4 minutes', now() + interval '20 minutes', '00000000-0000-0000-0000-0000000000a2'
from public.interviews where id = '61000000-0000-0000-0000-000000000001';
reset role;
select token as push_token from app.push_settings \gset
set role service_role;
create temp table claimed as select * from public.push_claim_due(:'push_token');
select tst.ok((select count(*) from claimed where source = 'task' and user_id = '00000000-0000-0000-0000-0000000000a2') = 1, 'задача з нагадуванням потрапила в розсилку');
select tst.ok((select count(*) from claimed where source = 'meeting' and kind = 'call') = 1, 'дзвінок за 5 хв потрапив у розсилку');
select tst.ok((select count(*) from claimed where user_id = '00000000-0000-0000-0000-0000000000a3') = 0, 'без підписки — нічого не надсилаємо');
select tst.ok((select count(*) from public.push_claim_due(:'push_token')) = 0, 'повторно те саме не надсилається');
select public.push_register_url('https://crm.example.test/');
reset role;
select tst.ok((select app_url from app.push_settings) = 'https://crm.example.test', 'сервер записав адресу сайту');
\echo '=== Тести push-сповіщень пройдено ==='
