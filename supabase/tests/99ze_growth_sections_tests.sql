-- Розвиток і комунікації: кар'єрні заходи і вузи на контакті
\set QUIET on
set client_min_messages = notice;
\echo '--- Кар''єрні заходи і вузи'

set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2');
insert into public.universities (id, name, short_name, city) values ('4a000000-0000-0000-0000-000000000001', 'Київський національний університет будівництва і архітектури', 'КНУБА', 'Київ');
insert into public.university_contacts (university_id, full_name, position, phone) values ('4a000000-0000-0000-0000-000000000001', 'Олена Петренко', 'Центр кар''єри', '+380671112233');
insert into public.learning_events (id, kind, title, starts_on, format, university_id) values
  ('4a100000-0000-0000-0000-000000000001', 'career', 'День кар''єри КНУБА', current_date + 30, 'offline', '4a000000-0000-0000-0000-000000000001');
select tst.ok((select count(*) from public.learning_events where kind = 'career' and url is null) = 1, 'захід вузу без посилання зберігається');

select tst.login('00000000-0000-0000-0000-0000000000a3');
select tst.ok((select count(*) from public.universities) = 1 and (select count(*) from public.university_contacts) = 1, 'колега бачить вуз і контакти');
select tst.ok(tst.rows($$update public.universities set description = 'Будівельний вуз' where id = '4a000000-0000-0000-0000-000000000001' returning 1$$) = 1, 'колега доповнює картку вузу');
select tst.ok(tst.rows($$update public.learning_events set city = 'Київ' where id = '4a100000-0000-0000-0000-000000000001' returning 1$$) = 1, 'колега змінює захід у графіку вузу');
select tst.ok(tst.rows($$delete from public.universities where id = '4a000000-0000-0000-0000-000000000001' returning 1$$) = 0, 'чужий вуз не видаляється');
select tst.blocked($$insert into public.learning_events (kind, title, url) values ('webinar', 'Х', 'https://x.test/k')$$, 'лише навчання або кар''єрний захід');

select tst.login('00000000-0000-0000-0000-0000000000a6');
select tst.ok((select count(*) from public.universities) = 0, 'неактивний не бачить вузів');

select tst.login('00000000-0000-0000-0000-0000000000a2');
delete from public.universities where id = '4a000000-0000-0000-0000-000000000001';
select tst.ok((select university_id from public.learning_events where id = '4a100000-0000-0000-0000-000000000001') is null
              and (select count(*) from public.university_contacts) = 0, 'видалення вузу прибирає контакти, захід лишається');
reset role;

select public.learning_notify(4, 'career');
select tst.ok((select count(*) from public.notifications where dedupe_key like 'career:%' and link = '/career-events')
              = (select count(*) from public.profiles where is_active), 'окреме сповіщення про кар''єрні заходи');
select tst.ok((select count(*) from public.menu_items where target_ref in ('learning', 'career_events', 'universities')) = 3, 'три пункти меню');
