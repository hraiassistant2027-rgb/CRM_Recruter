-- Бюджет на підбір: статті, план, витрати з погодженням, регулярні платежі, кошторис заходу
\set QUIET on
set client_min_messages = notice;
\echo '--- 57. Бюджет на підбір'
select tst.ok((select count(*) from public.budget_categories where code is not null) = 8, 'статті бюджету створено');
select tst.ok(exists (select 1 from public.menu_items where target_ref = 'budget_expenses'), 'у меню є «Реєстр витрат»');

insert into public.growth_projects (id, title, created_by)
values ('57000000-0000-0000-0000-000000000001', 'День кар''єри КНУБА', '00000000-0000-0000-0000-0000000000a1');

set role authenticated;
select set_config('request.headers', '{"x-workspace":"kan"}', false);

-- Суперадміністратор веде бюджет і погоджує
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
insert into public.budget_plans (category_id, month, amount)
select id, date_trunc('month', current_date)::date, 20000 from public.budget_categories where code = 'events';
select tst.ok((select count(*) from public.budget_plans) = 1, 'план на місяць збережено');
select tst.blocked($$insert into public.budget_plans (category_id, month, amount) select id, current_date - extract(day from current_date)::int + 2, 1 from public.budget_categories where code = 'events'$$,
                   'план — лише на перше число місяця');
select tst.blocked($$insert into public.budget_expenses (category_id, title, amount, expense_date) select id, 'Work.ua пакет', 100, current_date from public.budget_categories where code = 'ads'$$,
                   'рекламу вакансій вручну не внести — вона з «Витрат на пошук»');

insert into public.budget_estimate_items (id, project_id, title, planned)
values ('57100000-0000-0000-0000-000000000001', '57000000-0000-0000-0000-000000000001', 'Призи', 0);
insert into public.budget_estimate_items (project_id, parent_id, title, quantity, unit_price)
values ('57000000-0000-0000-0000-000000000001', '57100000-0000-0000-0000-000000000001', 'Powerbank', 3, 999.50);
select tst.ok((select planned from public.budget_estimate_items where title = 'Powerbank') = 2998.50, 'сума підстатті = кількість × ціна');
select tst.blocked($$insert into public.budget_estimate_items (project_id, parent_id, title) select project_id, id, 'Третій рівень' from public.budget_estimate_items where title = 'Powerbank'$$,
                   'у кошторисі лише два рівні');

insert into public.budget_expenses (id, category_id, title, amount, expense_date, status, estimate_item_id)
select '57200000-0000-0000-0000-000000000001', id, 'Powerbank ×3', 2998.50, current_date, 'pending', '57100000-0000-0000-0000-000000000001'
from public.budget_categories where code = 'events';
select tst.ok((select project_id from public.budget_expenses where id = '57200000-0000-0000-0000-000000000001') = '57000000-0000-0000-0000-000000000001',
              'витрата за статтею кошторису прив''язана до заходу');
select tst.ok((select workspace_id from public.budget_expenses where id = '57200000-0000-0000-0000-000000000001') = 'a1000000-0000-0000-0000-000000000001',
              'витрата записана в поточний простір');
insert into public.budget_funding (project_id, kind, amount, received_on, source)
values ('57000000-0000-0000-0000-000000000001', 'income', 5000, current_date, 'Партнер');
select tst.ok((select count(*) from public.budget_funding) = 1, 'транш на захід записано');

insert into public.budget_recurring (category_id, name, amount, period, next_date)
select id, 'ChatGPT Team', 900, 'month', current_date + 5 from public.budget_categories where code = 'software';
select tst.ok((select count(*) from public.budget_recurring) = 1, 'регулярний платіж додано');

-- Рекрутер бюджету не бачить
select tst.login('00000000-0000-0000-0000-0000000000a2');
select tst.ok((select count(*) from public.budget_expenses) = 0 and (select count(*) from public.budget_plans) = 0
          and (select count(*) from public.budget_recurring) = 0 and (select count(*) from public.budget_estimate_items) = 0,
              'рекрутер бюджету не бачить');
select tst.blocked($$insert into public.budget_expenses (category_id, title, amount, expense_date) select id, 'Кава', 100, current_date from public.budget_categories where code = 'other'$$,
                   'рекрутер витрати не вносить');
select tst.ok((select count(*) from public.budget_categories) >= 8, 'статті бачать усі (для довідників)');

-- Адміністратор веде бюджет, але не погоджує
reset role;
insert into public.user_roles (user_id, role_id)
select '00000000-0000-0000-0000-0000000000a3', id from public.roles where code = 'admin';
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a3', 'aal2');
select tst.ok((select count(*) from public.budget_expenses) = 1, 'адміністратор бачить реєстр витрат');
select tst.blocked($$update public.budget_expenses set status = 'approved' where id = '57200000-0000-0000-0000-000000000001'$$,
                   'адміністратор без права погодження витрату не погоджує');
select tst.ok(tst.rows($$update public.budget_expenses set amount = 2900 where id = '57200000-0000-0000-0000-000000000001'$$) = 1,
              'адміністратор змінює суму витрати');

select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select tst.ok(tst.rows($$update public.budget_expenses set status = 'approved', approval_note = 'Ок' where id = '57200000-0000-0000-0000-000000000001'$$) = 1,
              'суперадміністратор погоджує витрату');
select tst.ok((select approved_by = '00000000-0000-0000-0000-0000000000a1' and approved_at is not null
               from public.budget_expenses where id = '57200000-0000-0000-0000-000000000001'), 'записано, хто і коли погодив');
select tst.ok(tst.rows($$update public.budget_expenses set status = 'pending' where id = '57200000-0000-0000-0000-000000000001'$$) = 1,
              'витрату можна повернути на погодження');
select tst.ok((select approved_by is null from public.budget_expenses where id = '57200000-0000-0000-0000-000000000001'),
              'повернення на погодження знімає позначку');
select tst.blocked($$update public.budget_categories set is_active = false where code = 'ads'$$,
                   'статтю «Реклама вакансій» не вимкнути');

-- Вигляд «KAN Finance»: доопрацювання, погоджена сума, джерело оплати, надходження без заходу, перерозподіл, архів звітів
select tst.ok(tst.rows($$update public.budget_expenses set status = 'rework', approval_note = 'Додайте рахунок' where id = '57200000-0000-0000-0000-000000000001'$$) = 1,
              'керівник повертає витрату на доопрацювання');
select tst.ok(tst.rows($$update public.budget_expenses set status = 'approved', approved_amount = 2500, funding_source = 'received' where id = '57200000-0000-0000-0000-000000000001'$$) = 1,
              'керівник погоджує меншу суму, джерело — отримані кошти');
select tst.blocked($$update public.budget_expenses set funding_source = 'cash' where id = '57200000-0000-0000-0000-000000000001'$$,
                   'джерело оплати — лише пряма оплата або отримані кошти');
insert into public.budget_funding (kind, amount, received_on, source) values ('income', 1000, current_date, 'Фінвідділ');
select tst.ok((select workspace_id from public.budget_funding where project_id is null) = 'a1000000-0000-0000-0000-000000000001',
              'надходження на «Загальні витрати» — без заходу, у поточному просторі');
insert into public.budget_funding (project_id, kind, amount, received_on, transfer_id) values
  (null, 'transfer', -300, current_date, '57900000-0000-0000-0000-000000000001'),
  ('57000000-0000-0000-0000-000000000001', 'transfer', 300, current_date, '57900000-0000-0000-0000-000000000001');
select tst.ok((select sum(amount) from public.budget_funding where kind = 'transfer') = 0, 'перерозподіл — пара записів мінус / плюс');
select tst.blocked($$insert into public.budget_funding (kind, amount, received_on) values ('income', -5, current_date)$$,
                   'від’ємна сума — лише для перерозподілу');
insert into public.budget_funding (kind, amount, received_on, estimate_item_id)
values ('income', 700, current_date, '57100000-0000-0000-0000-000000000001');
select tst.ok((select project_id from public.budget_funding where amount = 700) = '57000000-0000-0000-0000-000000000001',
              'цільове фінансування статті кошторису прив''язується до заходу');
update public.growth_projects set finance_label = 'KAN · CAREER' where id = '57000000-0000-0000-0000-000000000001';
select tst.ok((select finance_label from public.growth_projects where id = '57000000-0000-0000-0000-000000000001') = 'KAN · CAREER', 'підпис обкладинки фінансового кабінету');
insert into public.budget_reports (title, kind, params) values ('Звіт · День кар''єри', 'event', '{"project":"57000000-0000-0000-0000-000000000001"}');
select tst.ok((select count(*) from public.budget_reports) = 1, 'звіт збережено в архів');

-- Точкові правки: погодження статей, особисті кошти, документи, обкладинка, історія, знімок звіту
select tst.ok(tst.rows($$update public.budget_estimate_items set approval = 'approved' where title = 'Powerbank'$$) = 1,
              'керівник погоджує кінцеву статтю кошторису');
select tst.ok((select planned from public.budget_estimate_items where title = 'Powerbank') = 2998.50, 'погодження не змінює план');
select tst.blocked($$update public.budget_estimate_items set approval = 'rejected' where id = '57100000-0000-0000-0000-000000000001'$$,
                   'статус статті з підпунктами вручну не ставиться');
insert into public.budget_expenses (id, category_id, title, amount, expense_date, status, funding_source, estimate_item_id)
select '57200000-0000-0000-0000-000000000002', id, 'Призи власним коштом', 400, current_date, 'paid', 'personal',
       (select id from public.budget_estimate_items where title = 'Powerbank')
from public.budget_categories where code = 'events';
select tst.ok(tst.rows($$update public.budget_expenses set compensated_at = current_date where id = '57200000-0000-0000-0000-000000000002'$$) = 1,
              'особисті кошти позначено компенсованими');
select tst.ok((select compensated_by = '00000000-0000-0000-0000-0000000000a1' from public.budget_expenses where id = '57200000-0000-0000-0000-000000000002'),
              'записано, хто позначив компенсацію');
update public.budget_expenses set funding_source = 'direct' where id = '57200000-0000-0000-0000-000000000002';
select tst.ok((select compensated_at is null from public.budget_expenses where id = '57200000-0000-0000-0000-000000000002'),
              'компенсація лише для особистих коштів');
update public.budget_expenses set file_path = 'x/receipt.pdf', file_name = 'receipt.pdf', mime_type = 'application/pdf'
 where id = '57200000-0000-0000-0000-000000000002';
select tst.ok((select count(*) from public.budget_documents where expense_id = '57200000-0000-0000-0000-000000000002' and project_id = '57000000-0000-0000-0000-000000000001') = 1,
              'чек витрати — той самий документ у заході');
insert into public.budget_documents (id, project_id, title, doc_type, file_path, file_name)
values ('57300000-0000-0000-0000-000000000001', '57000000-0000-0000-0000-000000000001', 'Договір з друкарнею', 'contract', 'docs/d.pdf', 'd.pdf');
select tst.ok((select workspace_id from public.budget_documents where id = '57300000-0000-0000-0000-000000000001') = 'a1000000-0000-0000-0000-000000000001',
              'документ заходу без витрати — у поточному просторі');
select tst.blocked($$insert into public.growth_projects (id, title, created_by) values ('57000000-0000-0000-0000-000000000002', 'Інший захід', '00000000-0000-0000-0000-0000000000a1');
                     insert into public.budget_documents (project_id, expense_id, title, file_path, file_name)
                     values ('57000000-0000-0000-0000-000000000002', '57200000-0000-0000-0000-000000000002', 'Чужий', 'a', 'a')$$,
                   'документ не прив''язати до витрати іншого заходу');
delete from public.budget_documents where expense_id = '57200000-0000-0000-0000-000000000002';
select tst.ok((select file_path is null from public.budget_expenses where id = '57200000-0000-0000-0000-000000000002'),
              'видалений документ зникає і з картки витрати');
select tst.ok(tst.rows($$update public.growth_projects set cover_path = 'covers/x.jpg', cover_mime = 'image/jpeg' where id = '57000000-0000-0000-0000-000000000001'$$) = 1,
              'обкладинка івенту зберігається за заходом');
select tst.blocked($$update public.growth_projects set cover_mime = 'application/pdf' where id = '57000000-0000-0000-0000-000000000001'$$,
                   'обкладинка — лише фото');
select tst.ok((select count(*) from public.budget_documents where file_path like 'covers/%') = 0, 'обкладинка не потрапляє в документи');
select tst.ok((select count(*) from public.budget_project_history('57000000-0000-0000-0000-000000000001') where entity = 'budget_estimate_items' and after ->> 'approval' = 'approved') >= 1,
              'історія заходу бачить погодження статті');
insert into public.budget_reports (title, kind, params, snapshot) values ('Знімок', 'event', '{}', '<div id="printpaper">Звіт</div>');
select tst.ok((select snapshot from public.budget_reports where title = 'Знімок') like '%printpaper%', 'архів зберігає знімок звіту');
delete from public.budget_reports where title = 'Знімок';

-- №07: напрями, підстатті, перерозподіл однією операцією
select tst.blocked($$insert into public.budget_funding (kind, amount, received_on) values ('transfer', 50, current_date)$$,
                   'перерозподіл без номера операції не записується');
select tst.blocked($$insert into public.budget_funding (kind, amount, received_on, transfer_id) values ('transfer', 50, current_date, '57900000-0000-0000-0000-000000000002')$$,
                   'половина перерозподілу без пари не записується');
insert into public.budget_categories (id, name, parent_id, comment)
select '57400000-0000-0000-0000-000000000001', '  Work.ua  ', id, 'Пакети вакансій' from public.budget_categories where code = 'software';
select tst.ok((select name from public.budget_categories where id = '57400000-0000-0000-0000-000000000001') = 'Work.ua', 'новий напрям — підстаття в тому ж довіднику');
select tst.blocked($$insert into public.budget_categories (name, parent_id) values ('Третій рівень статті', '57400000-0000-0000-0000-000000000001')$$,
                   'підстатті лише одного рівня');
select tst.ok((select count(*) from public.budget_expenses where title = 'Work.ua') = 0, 'створення напряму не створює витрату');
insert into public.budget_funding (kind, amount, received_on, transfer_id, project_id, category_id, recurring_id) values
  ('transfer', -100, current_date, '57900000-0000-0000-0000-000000000003', '57000000-0000-0000-0000-000000000001', null, null),
  ('transfer', 100, current_date, '57900000-0000-0000-0000-000000000003', null, '57400000-0000-0000-0000-000000000001', null);
select tst.ok((select project_id is null from public.budget_funding where category_id = '57400000-0000-0000-0000-000000000001'),
              'напрям-стаття бюджету без заходу');
select tst.ok((select sum(amount) from public.budget_funding where kind = 'transfer') = 0, 'перерозподіл не змінює загальну суму');
insert into public.budget_funding (kind, amount, received_on, transfer_id, recurring_id)
select 'transfer', v, current_date, '57900000-0000-0000-0000-000000000004', case when v > 0 then id end
from public.budget_recurring, (values (-40), (40)) t(v);
select tst.ok((select project_id is null from public.budget_funding where recurring_id is not null), 'напрям — регулярний платіж');

-- №08: компенсація особистих витрат співробітникам
insert into public.budget_expenses (id, category_id, title, amount, expense_date, status, funding_source, paid_by, estimate_item_id)
select '57200000-0000-0000-0000-000000000003', id, 'Таксі на захід', 2500, current_date, 'paid', 'personal', 'Олена Тестова',
       (select id from public.budget_estimate_items where title = 'Powerbank')
from public.budget_categories where code = 'events';
select tst.blocked($$insert into public.budget_funding (kind, amount, received_on, expense_id, comp_source) values ('compensation', 100, current_date, '57200000-0000-0000-0000-000000000003', 'direct')$$,
                   'компенсація без отримувача не записується');
select tst.blocked($$insert into public.budget_funding (kind, amount, received_on, recipient, comp_source) values ('compensation', 100, current_date, 'Олена Тестова', 'direct')$$,
                   'компенсація лише з прив''язкою до витрати');
insert into public.budget_funding (kind, amount, received_on, expense_id, recipient, comp_source, project_id)
values ('compensation', 1000, current_date, '57200000-0000-0000-0000-000000000003', 'Олена Тестова', 'received', '57000000-0000-0000-0000-000000000001');
insert into public.budget_funding (kind, amount, received_on, expense_id, recipient, comp_source)
values ('compensation', 1000, current_date, '57200000-0000-0000-0000-000000000003', 'Олена Тестова', 'direct');
select tst.ok((select sum(amount) from public.budget_funding where expense_id = '57200000-0000-0000-0000-000000000003') = 2000, 'часткові компенсації додаються');
select tst.blocked($$insert into public.budget_funding (kind, amount, received_on, expense_id, recipient, comp_source) values ('compensation', 501, current_date, '57200000-0000-0000-0000-000000000003', 'Олена Тестова', 'direct')$$,
                   'компенсація не більша за залишок боргу');
select tst.ok((select amount from public.budget_expenses where id = '57200000-0000-0000-0000-000000000003') = 2500, 'компенсація не змінює факт витрати');
select tst.blocked($$insert into public.budget_funding (kind, amount, received_on, expense_id, recipient, comp_source) values ('compensation', 10, current_date, '57200000-0000-0000-0000-000000000001', 'Олена Тестова', 'direct')$$,
                   'компенсувати можна лише особисті кошти');

select tst.login('00000000-0000-0000-0000-0000000000a3', 'aal2');
select tst.blocked($$update public.budget_expenses set approved_amount = 2900 where id = '57200000-0000-0000-0000-000000000001'$$,
                   'адміністратор без права погодження не змінює погоджену суму');
select tst.blocked($$update public.budget_expenses set status = 'rework' where id = '57200000-0000-0000-0000-000000000001'$$,
                   'адміністратор без права погодження не повертає на доопрацювання');
select tst.ok((select count(*) from public.budget_reports) = 1, 'адміністратор бачить архів звітів');
select tst.blocked($$update public.budget_estimate_items set approval = 'rejected' where title = 'Powerbank'$$,
                   'адміністратор без права погодження статті не погоджує');
select tst.ok((select count(*) from public.budget_project_history('57000000-0000-0000-0000-000000000001')) > 0,
              'адміністратор бачить історію заходу');
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');

select set_config('request.headers', '', false);
reset role;
delete from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000a3'
  and role_id = (select id from public.roles where code = 'admin');
\echo '=== Тести бюджету пройдено ==='
