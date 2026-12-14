-- Онбординг: конструктор власних опитувальників
\set QUIET on
set client_min_messages = notice;
\echo '--- Конструктор опитувальників онбордингу'

set role authenticated;
select set_config('request.headers', '{"x-workspace":"kan"}', false);

-- Рекрутер складає опитувальник
select tst.login('00000000-0000-0000-0000-0000000000a2');
insert into public.onboarding_forms (id, title, questions)
values ('49000000-0000-0000-0000-000000000001', 'Перший тиждень',
        '[{"id":"q1","text":"Чи все зрозуміло?","kind":"scale","options":[],"required":true,"sort_order":1}]');
select tst.ok((select workspace_id from public.onboarding_forms where id = '49000000-0000-0000-0000-000000000001')
              = 'a1000000-0000-0000-0000-000000000001', 'рекрутер створює опитувальник у своєму просторі');
select tst.ok((select length(token) from public.onboarding_forms where id = '49000000-0000-0000-0000-000000000001') = 64,
              'у опитувальника є секретне посилання');
select tst.ok((select created_by from public.onboarding_forms where id = '49000000-0000-0000-0000-000000000001')
              = '00000000-0000-0000-0000-0000000000a2', 'автора записано');
select tst.blocked($$insert into public.onboarding_forms (title, questions) values ('Х', '{}')$$, 'питання — лише список, назва не порожня');

-- HR заповнює за колегу
insert into public.onboarding_form_responses (form_id, workspace_id, respondent_name, questions, answers, filled_by)
select id, null, 'Колега', questions, '{"q1":4}', 'hr'
from public.onboarding_forms where id = '49000000-0000-0000-0000-000000000001';
select tst.ok((select workspace_id from public.onboarding_form_responses) = 'a1000000-0000-0000-0000-000000000001',
              'відповідь отримує простір опитувальника');
select tst.blocked($$update public.onboarding_forms set workspace_id = (select id from public.workspaces where id <> 'a1000000-0000-0000-0000-000000000001' limit 1) where id = '49000000-0000-0000-0000-000000000001'$$,
                   'простір опитувальника не змінюється');

-- Керівник-замовник і користувач без ролі не бачать опитувальників і відповідей
select tst.ok(not exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                          where r.code = 'hiring_manager' and rp.permission_code = 'applications.update'),
              'у ролі керівника-замовника немає доступу до опитувальників колег');
select tst.login('00000000-0000-0000-0000-0000000000a5');
select tst.ok((select count(*) from public.onboarding_forms) = 0 and (select count(*) from public.onboarding_form_responses) = 0, 'користувач без прав не бачить опитувальників і відповідей');
select tst.blocked($$insert into public.onboarding_forms (title) values ('Моє опитування')$$, 'користувач без прав не створює опитувальників');

-- Інший простір не бачить опитувальників KAN
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select tst.ok((select count(*) from public.onboarding_forms) = 1, 'адміністратор бачить опитувальник');
select set_config('request.headers', '{"x-workspace":"homehub"}', false);
select tst.ok((select count(*) from public.onboarding_forms) = 0, 'HomeHub не бачить опитувальників KAN Talent');

-- Видалення опитувальника прибирає і відповіді
select set_config('request.headers', '{"x-workspace":"kan"}', false);
delete from public.onboarding_forms where id = '49000000-0000-0000-0000-000000000001';
select set_config('request.headers', '', false);
reset role;
select tst.ok((select count(*) from public.onboarding_form_responses) = 0, 'разом з опитувальником видаляються відповіді');
\echo '=== Тести конструктора опитувальників пройдено ==='
