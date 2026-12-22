-- Work.ua: відгуки різних видів (резюме, відкритий телефон, чат) можуть мати однакові номери,
-- тому відгук однозначно визначає трійка «кабінет + номер + вид».
update public.job_board_applies set kind = 'send' where kind is null;
alter table public.job_board_applies alter column kind set default 'send';
alter table public.job_board_applies alter column kind set not null;
alter table public.job_board_applies drop constraint job_board_applies_pkey;
alter table public.job_board_applies add primary key (account_id, external_id, kind);
