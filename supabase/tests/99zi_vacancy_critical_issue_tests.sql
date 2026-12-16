-- «Критична проблема» вакансії і джерело «Реферальна програма»
\set QUIET on
set client_min_messages = notice;
\echo '--- 54. Критична проблема вакансії'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2');
select tst.ok(tst.rows($$update public.vacancies set critical_issue = 'Замовник не погоджує зарплату', critical_issue_at = now()
  where id = '20000000-0000-0000-0000-000000000001'$$) = 1,
              'рекрутер записує критичну проблему у свою вакансію');
select tst.ok(tst.rows($$update public.vacancies set critical_issue = 'Х' where id = '20000000-0000-0000-0000-000000000002'$$) = 0,
              'у чужу вакансію критичну проблему не записати');
select tst.blocked($$update public.vacancies set critical_issue = repeat('х', 501) where id = '20000000-0000-0000-0000-000000000001'$$,
              'критична проблема — не довше 500 символів');
select tst.ok((select count(*) from public.vacancies where critical_issue is not null and deleted_at is null) >= 1,
              'вакансія з критичною проблемою видна для дашборда');
select tst.ok((select count(*) from public.sources where name = 'Реферальна програма' and is_active) = 1,
              'є джерело «Реферальна програма»');
reset role;
update public.vacancies set critical_issue = null, critical_issue_at = null where id = '20000000-0000-0000-0000-000000000001';
\echo '=== Тести критичної проблеми пройдено ==='
