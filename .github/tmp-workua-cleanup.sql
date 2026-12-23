-- Лише читання. Старий кабінет видалено; його кандидати = згода Work.ua, створені до підключення нового кабінету
create temp table t as
  select c.* from public.candidates c
   where exists (select 1 from public.consents k where k.candidate_id = c.id and k.source = 'Відгук на вакансію на Work.ua')
     and c.created_at < (select min(created_at) from public.job_board_accounts where provider = 'work_ua');
select 'old_created ' || count(*) || ' in_trash ' || count(*) filter (where deleted_at is not null)
     || ' linked_new_acc ' || count(*) filter (where exists (select 1 from public.job_board_applies a where a.candidate_id = t.id))
     || ' orphan ' || count(*) filter (where not exists (select 1 from public.job_board_applies a where a.candidate_id = t.id)) from t;
select 'orphan_signals notes ' || count(*) filter (where exists (select 1 from public.notes n where n.candidate_id = t.id and n.deleted_at is null))
     || ' interviews ' || count(*) filter (where exists (select 1 from public.interviews i join public.applications p on p.id = i.application_id where p.candidate_id = t.id))
     || ' stage_moved ' || count(*) filter (where exists (select 1 from public.applications p where p.candidate_id = t.id and p.stage_changed_at > p.created_at + interval '1 minute'))
     || ' edited ' || count(*) filter (where updated_at > created_at + interval '10 minutes')
     || ' reviewed ' || count(*) filter (where review_status <> 'unreviewed')
     || ' apps ' || count(*) filter (where exists (select 1 from public.applications p where p.candidate_id = t.id and p.deleted_at is null))
  from t where not exists (select 1 from public.job_board_applies a where a.candidate_id = t.id);
select 'min_old ' || to_char(min(created_at) at time zone 'UTC','MM-DD HH24:MI') || ' max_old ' || to_char(max(created_at) at time zone 'UTC','MM-DD HH24:MI') from t;
