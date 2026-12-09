-- Пам'ять голосового асистента: кожен рекрутер бачить і змінює лише свою
\set QUIET on
set client_min_messages = notice;
\echo '--- 51. Пам''ять асистента'
set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select public.assistant_remember('phrase', 'відкрий воронку', 'Воронка', '[{"type":"navigate","href":"/pipeline"}]');
select public.assistant_remember('phrase', 'відкрий воронку', '', null);
select tst.ok((select uses from public.assistant_memory where phrase = 'відкрий воронку') = 2, 'повтор фрази збільшує лічильник');
select tst.ok((select plan->0->>'href' from public.assistant_memory where phrase = 'відкрий воронку') = '/pipeline', 'план фрази зберігся');
select public.assistant_remember('alias', 'закупівельник', 'вакансія Менеджер з закупівель', null);
select tst.blocked($$insert into public.assistant_memory (kind, phrase, owner_id) values ('alias', 'чуже', '00000000-0000-0000-0000-0000000000a3')$$,
                   'не можна записати пам''ять іншому');
select tst.login('00000000-0000-0000-0000-0000000000a3', 'aal2');
select tst.ok((select count(*) from public.assistant_memory) = 0, 'інший рекрутер не бачить чужої пам''яті');
select public.assistant_remember('phrase', 'відкрий воронку', 'Інше', '[]');
select tst.ok((select uses from public.assistant_memory where phrase = 'відкрий воронку') = 1, 'однакова фраза в іншого рекрутера — окремий запис');
delete from public.assistant_memory where kind = 'alias';
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select tst.ok((select count(*) from public.assistant_memory) = 0, 'адміністратор не бачить чужої пам''яті');
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select tst.ok((select count(*) from public.assistant_memory) = 2, 'чужі не видалили пам''ять');
reset role;
\echo '=== Тести пам''яті асистента пройдено ==='
