-- Перенести в Кошик 33 картки старого імпорту Work.ua, які не прив'язані до нового кабінету і з якими не працювали
begin;
create temp table t as
  select c.id from public.candidates c
   where exists (select 1 from public.consents k where k.candidate_id = c.id and k.source = 'Відгук на вакансію на Work.ua')
     and c.created_at < (select min(created_at) from public.job_board_accounts where provider = 'work_ua')
     and c.deleted_at is null
     and c.updated_at <= c.created_at + interval '10 minutes'
     and c.review_status = 'unreviewed'
     and not exists (select 1 from public.job_board_applies a where a.candidate_id = c.id)
     and not exists (select 1 from public.notes n where n.candidate_id = c.id and n.deleted_at is null)
     and not exists (select 1 from public.applications p where p.candidate_id = c.id and p.deleted_at is null);
do $$ begin if (select count(*) from t) <> 33 then raise exception 'expected 33, got %', (select count(*) from t); end if; end $$;
update public.candidates set deleted_at = now() where id in (select id from t);
select 'trashed ' || count(*) from public.candidates where id in (select id from t) and deleted_at is not null;
commit;
select 'old_left_active ' || count(*) from public.candidates c
 where exists (select 1 from public.consents k where k.candidate_id = c.id and k.source = 'Відгук на вакансію на Work.ua')
   and c.created_at < (select min(created_at) from public.job_board_accounts where provider = 'work_ua') and c.deleted_at is null;
