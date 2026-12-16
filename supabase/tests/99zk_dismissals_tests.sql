-- Звільнені кандидати: позначка в картці, анкети адаптації, статистика
\set QUIET on
set client_min_messages = notice;
\echo '--- 56. Звільнені кандидати'
create temp table _d as select '40000000-0000-0000-0000-000000000003'::uuid as id, (select hired_at from public.applications where id = '40000000-0000-0000-0000-000000000003') as was;
grant select on _d to authenticated;
alter table public.applications disable trigger user;
alter table public.applications enable trigger trg_applications_adaptation;
update public.applications set hired_at = null where id = (select id from _d);
update public.applications set hired_at = now() - interval '40 days' where id = (select id from _d);
alter table public.applications enable trigger user;
select tst.ok((select count(*) from public.adaptation_surveys where application_id = (select id from _d) and status = 'pending') >= 1,
              'для найнятого заплановано анкети адаптації');

set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.blocked($$update public.applications set dismissed_on = current_date, dismissal_reasons = '{}' where id = '40000000-0000-0000-0000-000000000003'$$,
              'без причини звільнення не зберегти');
select tst.blocked($$update public.applications set dismissed_on = current_date, dismissal_reasons = '{other}' where id = '40000000-0000-0000-0000-000000000003'$$,
              '«Інша» без тексту не зберегти');
select tst.blocked($$update public.applications set dismissed_on = current_date, dismissal_reasons = '{weird}' where id = '40000000-0000-0000-0000-000000000003'$$,
              'невідому причину не зберегти');
select tst.blocked($$update public.applications set dismissed_on = current_date - 100, dismissal_reasons = '{salary}' where id = '40000000-0000-0000-0000-000000000003'$$,
              'дата звільнення не раніше виходу на роботу');
select tst.blocked($$update public.applications set dismissed_on = current_date, dismissal_reasons = '{salary}' where id = '40000000-0000-0000-0000-000000000001'$$,
              'не найнятого кандидата звільнити не можна');
select tst.ok(tst.rows($$update public.applications set dismissed_on = current_date, dismissal_reasons = '{manager,other,manager}',
                          dismissal_other = ' графік без вихідних ', dismissal_note = 'Конфлікт з виконробом'
                        where id = '40000000-0000-0000-0000-000000000003'$$) = 1,
              'рекрутер позначає свого найнятого кандидата звільненим');
select tst.ok((select dismissal_reasons = '{manager,other}' and dismissal_other = 'графік без вихідних'
                      and dismissed_by = '00000000-0000-0000-0000-0000000000a2' and dismissed_at is not null
               from public.applications where id = '40000000-0000-0000-0000-000000000003'),
              'причини без повторів, хто і коли — записано');
select tst.ok((public.dismissal_stats(current_date - 30, current_date) ->> 'dismissed')::int = 1
          and (public.dismissal_stats(current_date - 30, current_date) ->> 'early')::int = 1
          and (public.dismissal_stats(current_date - 30, current_date) -> 'reasons' -> 0 ->> 'count')::int = 1,
              'статистика: 1 звільнений, у перші 3 місяці, причини пораховано');
select tst.ok((public.dismissal_stats(current_date - 60, current_date, null, true) ->> 'hires_left')::int = 1,
              '«Мій стіл»: звільнений серед моїх наймів');
reset role;
select tst.ok((select count(*) from public.adaptation_surveys where application_id = (select id from _d) and status = 'pending') = 0,
              'після звільнення анкети адаптації скасовано');

set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a3', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok(tst.rows($$update public.applications set dismissed_on = null where id = '40000000-0000-0000-0000-000000000003'$$) = 0,
              'чужий рекрутер звільнення не змінює');
select tst.ok((public.dismissal_stats(current_date - 60, current_date, null, true) ->> 'hires_left')::int = 0,
              'у чужого рекрутера на столі цього звільнення немає');
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select tst.ok(tst.rows($$update public.applications set dismissed_on = null where id = '40000000-0000-0000-0000-000000000003'$$) = 1,
              'звільнення можна зняти, якщо помилились');
select tst.ok((select dismissal_reasons = '{}' and dismissal_other is null and dismissed_at is null
               from public.applications where id = '40000000-0000-0000-0000-000000000003'),
              'після зняття причини очищено');
select set_config('request.headers', '', false);
reset role;
select tst.ok((select count(*) from public.adaptation_surveys where application_id = (select id from _d) and status = 'pending') >= 1,
              'анкети адаптації повернулись');

alter table public.applications disable trigger user;
update public.applications set hired_at = (select was from _d) where id = (select id from _d);
alter table public.applications enable trigger user;
delete from public.adaptation_surveys where application_id = (select id from _d);
\echo '=== Тести звільнених пройдено ==='
