-- Швидкий пошук
\set QUIET on
set client_min_messages = notice;
\echo '--- 38. Швидкий пошук'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok(public.quick_search('а') is null, 'занадто короткий запит — нічого');
select tst.ok(jsonb_typeof(public.quick_search('ко') -> 'candidates') = 'array', 'пошук повертає кандидатів');
select set_config('request.headers', '', false);
reset role;
\echo '=== Тести пошуку пройдено ==='
