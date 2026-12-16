-- «Доробки»: помилки і пропозиції від команди, бачить і веде лише суперадмін
\set QUIET on
set client_min_messages = notice;
\echo '--- 55. Доробки'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2');
select tst.ok(tst.rows($$insert into public.feedback_items (kind, comment, page_path, page_title, screenshot_path)
  values ('bug', 'Кнопка «Зберегти» не працює', '/vacancies', 'Вакансії', 'x/1.jpg')$$) = 1,
              'рекрутер надсилає доробку');
select tst.blocked($$insert into public.feedback_items (comment, status) values ('Терміново!', 'urgent')$$,
              'рекрутер не ставить статус сам');
select tst.blocked($$insert into public.feedback_items (comment, created_by) values ('Від колеги', '00000000-0000-0000-0000-0000000000a3')$$,
              'не можна надіслати від імені колеги');
select tst.ok((select count(*) from public.feedback_items) = 1, 'автор бачить свою доробку');
select tst.ok(tst.rows($$update public.feedback_items set status = 'done'$$) = 0, 'рекрутер не змінює статус');
select tst.ok(tst.rows($$delete from public.feedback_items$$) = 0, 'рекрутер не видаляє доробку');

select tst.login('00000000-0000-0000-0000-0000000000a3');
select tst.ok((select count(*) from public.feedback_items) = 0, 'колега не бачить чужих доробок');

select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select tst.ok((select count(*) from public.feedback_items) = 1, 'суперадмін бачить усі доробки');
select tst.ok((select count(*) from public.notifications where kind = 'feedback' and link like '/feedback?open=%') = 1,
              'суперадміну приходить сповіщення в дзвіночок');
select tst.ok(tst.rows($$update public.feedback_items set status = 'urgent'$$) = 1, 'суперадмін ставить «термінова»');
update public.feedback_items set status = 'done', page_path = '/hack';
select tst.ok((select done_at is not null and page_path = '/vacancies' from public.feedback_items), 'виконано: дата ставиться сама, сторінка не змінюється');
select tst.ok(tst.rows($$delete from public.feedback_items$$) = 1, 'суперадмін видаляє доробку');
reset role;
delete from public.notifications where kind = 'feedback';
\echo '=== Тести доробок пройдено ==='
