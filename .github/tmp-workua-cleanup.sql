-- Лише читання. Кабінети Work.ua (без логінів)
select 'acc ' || left(id::text, 8) || ' created ' || to_char(created_at at time zone 'UTC', 'MM-DD HH24:MI') || ' status ' || status
       || ' imported ' || imported_total || ' applies ' || (select count(*) from public.job_board_applies a where a.account_id = j.id)
       || ' with_cand ' || (select count(distinct candidate_id) from public.job_board_applies a where a.account_id = j.id)
  from public.job_board_accounts j where provider = 'work_ua' order by created_at;
-- Для кожного кабінету: кандидати, створені його імпортом (є згода «Відгук на вакансію на Work.ua»), і чи з ними працювали
select 'acc ' || left(a.account_id::text, 8)
       || ' created_by_import ' || count(distinct c.id)
       || ' in_trash ' || count(distinct c.id) filter (where c.deleted_at is not null)
       || ' notes ' || count(distinct c.id) filter (where exists (select 1 from public.notes n where n.candidate_id = c.id and n.deleted_at is null))
       || ' interviews ' || count(distinct c.id) filter (where exists (select 1 from public.interviews i join public.applications p on p.id = i.application_id where p.candidate_id = c.id))
       || ' stage_moved ' || count(distinct c.id) filter (where exists (select 1 from public.applications p where p.candidate_id = c.id and p.stage_changed_at > p.created_at + interval '1 minute'))
       || ' edited ' || count(distinct c.id) filter (where c.updated_at > c.created_at + interval '10 minutes')
       || ' also_in_other_acc ' || count(distinct c.id) filter (where exists (select 1 from public.job_board_applies b where b.candidate_id = c.id and b.account_id <> a.account_id))
  from public.job_board_applies a
  join public.candidates c on c.id = a.candidate_id
 where exists (select 1 from public.consents k where k.candidate_id = c.id and k.source = 'Відгук на вакансію на Work.ua')
   and c.created_at <= a.imported_at + interval '1 minute'
 group by a.account_id;
select 'workua_consent_total ' || count(distinct k.candidate_id) || ' orphan_no_applies ' ||
       count(distinct k.candidate_id) filter (where not exists (select 1 from public.job_board_applies a where a.candidate_id = k.candidate_id))
  from public.consents k where k.source = 'Відгук на вакансію на Work.ua';
