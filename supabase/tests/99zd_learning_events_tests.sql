-- Розвиток і комунікації: заходи, особисті відмітки, автопошук і сповіщення
\set QUIET on
set client_min_messages = notice;
\echo '--- Розвиток і комунікації'

-- Автопошук пише сервер (service_role)
insert into public.learning_events (id, title, provider, starts_on, format, price, url, region, origin, created_by)
values ('49000000-0000-0000-0000-000000000001', 'HR-конференція', 'HR Ukraine', current_date + 20, 'online', 'Безкоштовно',
        'https://www.example.org/hr-conf/', 'ua', 'auto', null);
select tst.ok((select url_key from public.learning_events where id = '49000000-0000-0000-0000-000000000001') = 'example.org/hr-conf',
              'ключ посилання без http, www і кінцевого «/»');

set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2');
select tst.ok((select count(*) from public.learning_events) = 1, 'рекрутер бачить знайдені заходи');
select tst.blocked($$insert into public.learning_events (title, url) values ('Дубль', 'http://example.org/hr-conf')$$,
                   'той самий захід за іншим написанням посилання не додається вдруге');
select tst.blocked($$insert into public.learning_events (title, url, origin) values ('Підробка', 'https://x.test/a', 'auto')$$,
                   'користувач не може видати свій захід за автопошук');
insert into public.learning_events (id, title, url, starts_on, format) values
  ('49000000-0000-0000-0000-000000000002', 'Курс з рекрутингу', 'https://courses.test/recruiting', current_date + 5, 'offline');
select tst.ok(tst.rows($$update public.learning_events set price = '100 грн' where id = '49000000-0000-0000-0000-000000000002' returning 1$$) = 1,
              'свій доданий вручну захід можна змінити');
select tst.ok(tst.rows($$update public.learning_events set price = '1 грн' where id = '49000000-0000-0000-0000-000000000001' returning 1$$) = 1,
              'знайдений автопошуком захід колега може виправити');
select tst.blocked($$insert into public.learning_events (title, url, starts_on, ends_on) values ('Навпаки', 'https://x.test/b', current_date, current_date - 1)$$,
                   'дата завершення не раніше початку');

-- Відмітка: задача в календарі + відмітка, видно лише власнику
insert into public.recruiter_tasks (id, body, due_date) values ('49100000-0000-0000-0000-000000000001', 'Навчання: HR-конференція', current_date + 20);
insert into public.learning_marks (event_id, status, task_id) values ('49000000-0000-0000-0000-000000000001', 'picked', '49100000-0000-0000-0000-000000000001');
select tst.ok((select count(*) from public.learning_marks) = 1, 'рекрутер відмітив захід');

select tst.login('00000000-0000-0000-0000-0000000000a3');
select tst.ok((select count(*) from public.learning_marks) = 0, 'чужих відміток не видно');
select tst.ok(tst.rows($$delete from public.learning_events where id = '49000000-0000-0000-0000-000000000002' returning 1$$) = 0,
              'чужий захід не видаляється');
select tst.blocked($$insert into public.learning_marks (user_id, event_id, status) values ('00000000-0000-0000-0000-0000000000a2', '49000000-0000-0000-0000-000000000002', 'hidden')$$,
                   'відмітку за іншого не поставити');
select tst.ok((select count(*) from public.learning_scan_status()) = 1, 'стан автопошуку видно користувачу');
select tst.blocked($$select public.learning_scan_begin(null, 60)$$, 'користувач не запускає пошук напряму');
select tst.blocked($$select public.learning_notify(3)$$, 'користувач не розсилає сповіщення');

select tst.login('00000000-0000-0000-0000-0000000000a6');
select tst.ok((select count(*) from public.learning_events) = 0, 'неактивний користувач заходів не бачить');

-- Видалення задачі не ламає відмітку
select tst.login('00000000-0000-0000-0000-0000000000a2');
delete from public.recruiter_tasks where id = '49100000-0000-0000-0000-000000000001';
select tst.ok((select task_id from public.learning_marks where event_id = '49000000-0000-0000-0000-000000000001') is null,
              'видалена задача лише знімає зв''язок з відміткою');
reset role;

-- Автопошук: не частіше за інтервал, неправильний токен — відмова
select tst.ok(public.learning_scan_begin(null, 60), 'перший пошук починається');
select tst.ok(not public.learning_scan_begin(null, 60), 'другий одразу — ні (пошук іде)');
select public.learning_scan_finish(2, null);
select tst.ok(not public.learning_scan_begin(null, 60), 'менше години після пошуку — ні');
select tst.ok(public.learning_scan_begin(null, 0), 'з нульовим інтервалом — так');
select tst.blocked($$select public.learning_scan_begin('wrong', 0)$$, 'чужий токен не приймається');
select tst.ok(public.learning_scan_begin((select token from app.push_settings), 0) is not null, 'токен бази приймається');

select public.learning_notify(2);
select public.learning_notify(3);
select tst.ok((select count(*) from public.notifications where dedupe_key like 'learning:%')
              = (select count(*) from public.profiles where is_active), 'одне сповіщення на день кожному активному');
select tst.ok((select count(*) from public.notifications where dedupe_key like 'learning:%' and body like '%— 3.%')
              = (select count(*) from public.profiles where is_active), 'сповіщення оновлюється новою кількістю');
select tst.ok(exists (select 1 from public.menu_items where target_ref = 'learning' and required_permission is null), 'пункт меню для всіх');
