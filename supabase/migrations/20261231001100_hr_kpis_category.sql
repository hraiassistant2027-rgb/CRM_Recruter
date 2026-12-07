-- Дашборд: показники HR окремо для робочих спеціальностей / офісних (p_category = worker | office | null — усі)
drop function if exists public.hr_kpis(date, date);
create or replace function public.hr_kpis(p_from date, p_to date, p_category text default null)
returns jsonb
language sql stable security invoker set search_path = '' as $$
with
  bounds as (
    select (p_from::timestamp at time zone 'Europe/Kyiv') as t0,
           ((p_to + 1)::timestamp at time zone 'Europe/Kyiv') as t1,
           (now() at time zone 'Europe/Kyiv')::date as today
  ),
  apps as (
    select a.*, s.kind as stage_kind, s.name as stage_name, s.sla_days
    from public.applications a
    join public.pipeline_stages s on s.id = a.stage_id
    join public.vacancies v on v.id = a.vacancy_id
    where a.deleted_at is null and v.deleted_at is null
      and (p_category is null or v.category = p_category)
  ),
  -- Закриті вакансії = кандидати, що вийшли на роботу (колонка «Працевлаштований») за період
  hires as (
    select a.* from apps a, bounds b
    where (a.hired_at is not null or a.stage_kind = 'hired')
      and coalesce(a.hired_at, a.stage_changed_at) >= b.t0 and coalesce(a.hired_at, a.stage_changed_at) < b.t1
  ),
  -- Офери: кандидат дійшов до етапу «Офер» (або далі — до виходу на роботу) у періоді;
  -- плюс усі, хто зараз чекає на етапах оферу, навіть якщо їх перенесли туди раніше
  offers as (
    select h.application_id
    from public.application_stage_history h
    join public.pipeline_stages s on s.id = h.to_stage_id and (s.kind in ('offer', 'hired') or s.contact_kind = 'offer')
    join apps a on a.id = h.application_id, bounds b
    where h.changed_at >= b.t0 and h.changed_at < b.t1
    union
    select a.id from apps a where a.stage_kind = 'offer' and a.closed_at is null
    union
    select h.id from hires h
  ),
  offer_outcome as (
    select o.application_id,
           case when a.hired_at is not null or a.stage_kind = 'hired' then 'accepted'
                when a.stage_kind in ('withdrawn', 'rejected') then 'declined'
                else 'pending' end as outcome
    from offers o join apps a on a.id = o.application_id
  ),
  ivs as (
    select i.status from public.interviews i, bounds b
    where i.starts_at >= b.t0 and i.starts_at < least(b.t1, now()) and i.status <> 'cancelled'
      and (p_category is null or exists (select 1 from apps a where a.id = i.application_id))
  ),
  open_v as (
    select v.*, (select today from bounds) - v.opened_at as days
    from public.vacancies v where v.deleted_at is null and v.status in ('open', 'on_hold')
      and (p_category is null or v.category = p_category)
  ),
  active_apps as (
    select * from apps where closed_at is null and stage_kind in ('open', 'offer')
  ),
  -- Останній рух по кандидатах вакансії: додали кандидата, перемістили по етапах або закрили (відмова тощо)
  last_move as (
    select a.vacancy_id, max(greatest(a.created_at, a.stage_changed_at, coalesce(a.closed_at, a.created_at))) as at
    from apps a group by a.vacancy_id
  ),
  stuck as (
    select a.id, a.candidate_id, a.vacancy_id, a.stage_name,
           floor(extract(epoch from now() - a.stage_changed_at) / 86400)::int as days, a.sla_days
    from active_apps a
    where a.sla_days is not null and a.stage_changed_at < now() - make_interval(days => a.sla_days)
  )
select jsonb_build_object(
  'hires', (select count(*) from hires),
  'time_to_hire', (select round(avg(extract(epoch from hired_at - created_at) / 86400)::numeric, 1) from hires),
  -- Time to fill: від відкриття вакансії до виходу кандидата на роботу (колонка «Працевлаштований»)
  'time_to_fill', (select round(avg(greatest(0, (coalesce(h.hired_at, h.stage_changed_at) at time zone 'Europe/Kyiv')::date - v.opened_at))::numeric, 1)
                   from hires h join public.vacancies v on v.id = h.vacancy_id
                   where v.opened_at is not null),
  'closed_vacancies', (select count(*) from hires),
  'new_candidates', (select count(*) from public.candidates c, bounds b
                     where c.deleted_at is null and c.created_at >= b.t0 and c.created_at < b.t1
                       and (p_category is null or c.category = p_category)),
  'new_applications', (select count(*) from apps a, bounds b where a.created_at >= b.t0 and a.created_at < b.t1),
  'offers', jsonb_build_object(
     'made', (select count(*) from offer_outcome),
     'accepted', (select count(*) from offer_outcome where outcome = 'accepted'),
     'declined', (select count(*) from offer_outcome where outcome = 'declined'),
     'pending', (select count(*) from offer_outcome where outcome = 'pending')),
  'interviews', jsonb_build_object(
     'total', (select count(*) from ivs),
     'done', (select count(*) from ivs where status = 'done'),
     'no_show', (select count(*) from ivs where status = 'no_show')),
  'headcount', jsonb_build_object(
     'needed', (select coalesce(sum(headcount), 0) from open_v),
     'hired', (select count(*) from apps a join open_v v on v.id = a.vacancy_id where a.hired_at is not null)),
  'overdue', coalesce((
     select jsonb_agg(jsonb_build_object('id', v.id, 'title', v.title, 'days', v.days, 'plan', v.planned_close_days) order by v.days - v.planned_close_days desc)
     from open_v v where v.planned_close_days is not null and v.days > v.planned_close_days), '[]'),
  'no_candidates', coalesce((
     -- days — скільки днів без кандидатів: від останнього руху по кандидатах (або від відкриття, якщо кандидатів не було)
     select jsonb_agg(x order by (x->>'days')::int desc) from (
       select jsonb_build_object('id', v.id, 'title', v.title,
                'days', greatest(0, (select today from bounds)
                                     - greatest(v.opened_at, coalesce((lm.at at time zone 'Europe/Kyiv')::date, v.opened_at)))) as x
       from open_v v left join last_move lm on lm.vacancy_id = v.id
       where v.status = 'open' and not exists (select 1 from active_apps a where a.vacancy_id = v.id)) t), '[]'),
  'stuck_total', (select count(*) from stuck),
  'stuck', coalesce((
     select jsonb_agg(x order by (x->>'over')::int desc) from (
       select jsonb_build_object('candidate_id', s.candidate_id, 'name', c.full_name, 'vacancy_id', s.vacancy_id,
                                 'vacancy', v.title, 'stage', s.stage_name, 'days', s.days, 'over', s.days - s.sla_days) as x
       from stuck s join public.candidates c on c.id = s.candidate_id join public.vacancies v on v.id = s.vacancy_id
       order by s.days - s.sla_days desc limit 8) t), '[]'),
  'recruiters', coalesce((
     select jsonb_agg(r order by (r->>'closed')::int desc, (r->>'hires')::int desc, (r->>'active')::int desc) from (
       select jsonb_build_object(
         'id', p.id,
         'name', p.full_name,
         'avatar', case when p.avatar_path is not null then p.avatar_updated_at end,
         'vacancies', (select count(*) from open_v v where v.recruiter_id = p.id),
         'active', (select count(*) from active_apps a join public.vacancies v on v.id = a.vacancy_id where v.recruiter_id = p.id),
         'hires', (select count(*) from hires h join public.vacancies v on v.id = h.vacancy_id where v.recruiter_id = p.id),
         'closed', (select count(*) from hires h join public.vacancies v on v.id = h.vacancy_id where v.recruiter_id = p.id),
         'time_to_hire', (select round(avg(extract(epoch from h.hired_at - h.created_at) / 86400)::numeric, 1)
                          from hires h join public.vacancies v on v.id = h.vacancy_id where v.recruiter_id = p.id),
         'stuck', (select count(*) from stuck s join public.vacancies v on v.id = s.vacancy_id where v.recruiter_id = p.id)) as r
       from public.profiles p
       where exists (select 1 from public.vacancies v where v.recruiter_id = p.id and v.deleted_at is null
                     and (p_category is null or v.category = p_category)
                     and (v.status in ('open', 'on_hold') or v.closed_at >= p_from
                          or exists (select 1 from hires h where h.vacancy_id = v.id)))) t), '[]')
);
$$;
revoke execute on function public.hr_kpis(date, date, text) from public, anon;
grant execute on function public.hr_kpis(date, date, text) to authenticated;
