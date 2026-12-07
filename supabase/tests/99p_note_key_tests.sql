-- Позначка «Ключова інформація» на нотатках
\set QUIET on
set client_min_messages = notice;
\echo '--- 46. Ключові нотатки'
reset role;
insert into public.candidates (id, full_name, owner_id, workspace_id) values
  ('46000000-0000-0000-0000-000000000001', 'Ключ Тест Кандидат', '00000000-0000-0000-0000-0000000000a1', 'a1000000-0000-0000-0000-000000000001');
insert into public.notes (id, candidate_id, body, author_id) values
  ('46000000-0000-0000-0000-000000000011', '46000000-0000-0000-0000-000000000001', 'Готовий виїхати на об''єкт', '00000000-0000-0000-0000-0000000000a1');
-- Нотатка до кандидата HomeHub
insert into public.candidates (id, full_name, workspace_id) values
  ('46000000-0000-0000-0000-000000000002', 'Ключ HomeHub', 'a1000000-0000-0000-0000-000000000002');
insert into public.notes (id, candidate_id, body, author_id) values
  ('46000000-0000-0000-0000-000000000012', '46000000-0000-0000-0000-000000000002', 'Чужий простір', '00000000-0000-0000-0000-0000000000a1');

set role authenticated;
select tst.login('00000000-0000-0000-0000-0000000000a1', 'aal2');
select set_config('request.headers', '{"x-workspace":"kan"}', false);
select tst.ok(public.set_note_key('46000000-0000-0000-0000-000000000011', true), 'автор позначає нотатку ключовою');
select tst.ok((select is_key from public.notes where id = '46000000-0000-0000-0000-000000000011'), 'позначка збережена');
select tst.ok(not public.set_note_key('46000000-0000-0000-0000-000000000011', false), 'позначку можна зняти');
-- Рекрутер KAN не має доступу до HomeHub
select tst.login('00000000-0000-0000-0000-0000000000a2', 'aal2');
select tst.blocked($$select public.set_note_key('46000000-0000-0000-0000-000000000012', true)$$,
                   'рекрутер не позначить нотатку кандидата з чужого простору');
select set_config('request.headers', '', false);
reset role;
select tst.ok(not (select is_key from public.notes where id = '46000000-0000-0000-0000-000000000012'), 'чужа нотатка не змінилась');
\echo '=== Тести ключових нотаток пройдено ==='
