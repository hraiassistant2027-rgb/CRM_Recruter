-- Навчання: матеріали і дайджест
\set QUIET on
set client_min_messages = notice;
\echo '--- Матеріали і дайджест'
insert into public.learning_digests (body, items) values ('1. Тренд…', 3);
insert into public.learning_events (title, url, item_type, published_on, value, topic, origin, created_by)
values ('Дослідження ринку праці', 'https://research.test/2026', 'research', current_date - 3, 'Допоможе планувати зарплатні пропозиції', 'HR-аналітика', 'auto', null);

set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2');
select tst.ok((select count(*) from public.learning_digests) = 1, 'рекрутер бачить дайджест');
select tst.blocked($$insert into public.learning_digests (body) values ('x')$$, 'дайджест пише лише сервер');
select tst.ok((select value from public.learning_events where item_type = 'research') is not null, 'у матеріалу є практична цінність');
select tst.blocked($$insert into public.learning_events (title, url, item_type) values ('X', 'https://x.test/z', 'podcast')$$, 'лише відомі типи матеріалів');
select tst.login('00000000-0000-0000-0000-0000000000a6');
select tst.ok((select count(*) from public.learning_digests) = 0, 'неактивний не бачить дайджест');
reset role;
