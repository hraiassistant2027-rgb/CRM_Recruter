-- Витрати на пошук: рахунки за публікації і публікації вакансій
\set QUIET on
set client_min_messages = notice;
\echo '--- Витрати на пошук'
select tst.ok(exists (select 1 from public.sources where name = 'OLX') and exists (select 1 from public.sources where name = 'Газети'),
              'у джерелах є OLX і Газети');

set role authenticated;
select set_config('request.headers', '{"x-workspace":"kan"}', false);

-- Рахунок вносить адміністратор
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
insert into public.ad_invoices (id, source_id, amount, paid_on, kind, publications, valid_until, number)
select '48000000-0000-0000-0000-000000000001', id, 100000, current_date - 10, 'package', 60, current_date + 80, 'КБ-1'
from public.sources where name = 'robota.ua';
insert into public.ad_invoices (id, source_id, amount, paid_on, kind, period_from, period_to)
select '48000000-0000-0000-0000-000000000002', id, 5000, current_date - 5, 'subscription', current_date - 5, current_date + 25
from public.sources where name = 'OLX';
select tst.ok((select count(*) from public.ad_invoices) = 2, 'адміністратор вносить пакет і підписку');
select tst.blocked($$insert into public.ad_invoices (source_id, amount, paid_on, kind) select id, 100, current_date, 'package' from public.sources limit 1$$,
                   'пакет без кількості публікацій не зберігається');

-- Рекрутер записує публікацію на свою вакансію
select tst.login('00000000-0000-0000-0000-0000000000a2');
select tst.ok((select count(*) from public.ad_invoices) = 2, 'рекрутер бачить рахунки, щоб вибрати пакет');
select tst.blocked($$insert into public.ad_invoices (source_id, amount, paid_on, kind, publications) select id, 100, current_date, 'package', 1 from public.sources limit 1$$,
                   'рекрутер не вносить рахунки');
insert into public.ad_publications (invoice_id, vacancy_id, quantity)
values ('48000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 4);
select tst.ok((select workspace_id from public.ad_publications where vacancy_id = '20000000-0000-0000-0000-000000000001')
              = 'a1000000-0000-0000-0000-000000000001', 'публікація записана на свою вакансію в просторі вакансії');
select tst.blocked($$insert into public.ad_publications (invoice_id, vacancy_id) values ('48000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002')$$,
                   'на чужу вакансію рекрутер публікацію не записує');
select tst.blocked($$insert into public.ad_publications (invoice_id, vacancy_id, quantity) values ('48000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 57)$$,
                   'більше, ніж залишилось у пакеті (56), списати не можна');
select tst.blocked($$insert into public.ad_publications (invoice_id, vacancy_id, published_on) values ('48000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', current_date + 81)$$,
                   'після закінчення терміну пакета публікацію не записати');
select tst.blocked($$insert into public.ad_publications (invoice_id, vacancy_id, published_on) values ('48000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', current_date + 40)$$,
                   'публікація поза періодом підписки не записується');
insert into public.ad_publications (invoice_id, vacancy_id) values ('48000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001');

-- Рахунок з публікаціями: зменшити пакет нижче використаного чи видалити не можна
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select tst.blocked($$update public.ad_invoices set publications = 3 where id = '48000000-0000-0000-0000-000000000001'$$,
                   'пакет не можна зменшити нижче використаного');
select tst.blocked($$delete from public.ad_invoices where id = '48000000-0000-0000-0000-000000000001'$$,
                   'рахунок із публікаціями не видаляється');
update public.ad_invoices set publications = 70 where id = '48000000-0000-0000-0000-000000000001';
select tst.ok((select publications from public.ad_invoices where id = '48000000-0000-0000-0000-000000000001') = 70, 'кількість у пакеті можна виправити');

-- Керівник-замовник і користувач без прав витрат не бачать
select tst.ok(not exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                          where r.code = 'hiring_manager' and rp.permission_code like 'ad_costs.%'),
              'у ролі керівника-замовника немає доступу до витрат');
select tst.login('00000000-0000-0000-0000-0000000000a5');
select tst.ok((select count(*) from public.ad_invoices) = 0 and (select count(*) from public.ad_publications) = 0,
              'користувач без прав не бачить витрат');

-- Інший простір не бачить витрат KAN
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select set_config('request.headers', '{"x-workspace":"homehub"}', false);
select tst.ok((select count(*) from public.ad_invoices) = 0, 'HomeHub не бачить рахунків KAN Talent');

select set_config('request.headers', '', false);
reset role;
delete from public.ad_publications;
delete from public.ad_invoices;
\echo '=== Тести витрат на пошук пройдено ==='
