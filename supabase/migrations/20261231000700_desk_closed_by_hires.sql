-- Робочий стіл: «закрито вакансій» по місяцях = виходи на роботу (колонка «Працевлаштований»)
create or replace function public.recruiter_desk()
returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_now timestamptz := now();
  v_today date := (now() at time zone 'Europe/Kyiv')::date;
  v_week_start date := v_today - (extract(isodow from v_today)::int - 1);
  v_q_start date := date_trunc('quarter', v_today)::date;
  v_pipeline uuid;
  v_review int; v_interview int; v_offer int; v_hired int;
  v_result jsonb;
begin
  select id into v_pipeline from public.pipelines where is_default limit 1;
  select min(sort_order) filter (where kind = 'open' and sort_order > (select min(s2.sort_order) from public.pipeline_stages s2 where s2.pipeline_id = v_pipeline and s2.kind = 'open' and s2.is_active)),
         min(sort_order) filter (where contact_kind in ('phone', 'manager', 'polygraph')),
         min(sort_order) filter (where kind = 'offer'),
         min(sort_order) filter (where kind = 'hired')
    into v_review, v_interview, v_offer, v_hired
  from public.pipeline_stages where pipeline_id = v_pipeline and is_active;

  with my_v as (
    select v.* from public.vacancies v
    where v.deleted_at is null and v.status <> 'draft' and v.recruiter_id = v_me
  ),
  my_a as (
    select a.*, s.kind as stage_kind, s.sort_order as stage_sort,
           greatest(case when s.kind in ('open', 'offer', 'hired') then s.sort_order else 0 end,
                    coalesce((select max(hs.sort_order) from public.application_stage_history h
                              join public.pipeline_stages hs on hs.id = h.to_stage_id
                              where h.application_id = a.id and hs.kind in ('open', 'offer', 'hired')), 0)) as reached,
           coalesce(a.source_id, c.source_id) as src
    from public.applications a
    join public.vacancies v on v.id = a.vacancy_id and v.deleted_at is null and v.status <> 'draft'
    join public.pipeline_stages s on s.id = a.stage_id
    left join public.candidates c on c.id = a.candidate_id
    where a.deleted_at is null and (a.recruiter_id = v_me or v.recruiter_id = v_me)
  ),
  recent as (select * from my_a where my_a.created_at > v_now - interval '90 days'),
  my_i as (
    select i.*, c.full_name as candidate_name, c.id as candidate_id, v.title as vacancy_title
    from public.interviews i
    join public.applications a on a.id = i.application_id
    join public.vacancies v on v.id = a.vacancy_id
    join public.candidates c on c.id = a.candidate_id
    where i.status not in ('cancelled') and (i.organizer_id = v_me or a.recruiter_id = v_me or v.recruiter_id = v_me)
  ),
  plan as (
    select coalesce(sum(v.headcount), 0) as total,
           coalesce(sum(least(v.headcount, (select count(*) from public.applications a
                     where a.vacancy_id = v.id and a.deleted_at is null and a.hired_at is not null))), 0) as done
    from my_v v
    where v.status in ('open', 'on_hold') or (v.status = 'closed' and v.closed_at >= v_q_start)
  )
  select jsonb_build_object(
    'kpi', jsonb_build_object(
      'active_vacancies', (select count(*) from my_v where status in ('open', 'on_hold')),
      'active_vacancies_new', (select count(*) from my_v where status in ('open', 'on_hold') and opened_at > v_today - 30),
      'in_work', (select count(*) from my_a where stage_kind in ('open', 'offer')),
      'in_work_new', (select count(*) from my_a where stage_kind in ('open', 'offer') and created_at > v_now - interval '7 days'),
      'interviews_week', (select count(*) from my_i where (starts_at at time zone 'Europe/Kyiv')::date between v_week_start and v_week_start + 6),
      'interviews_today', (select count(*) from my_i where (starts_at at time zone 'Europe/Kyiv')::date = v_today),
      'plan_total', (select total from plan),
      'plan_done', (select done from plan)),
    'funnel', jsonb_build_object(
      'total', (select count(*) from recent),
      'prev', (select count(*) from my_a where created_at <= v_now - interval '30 days' and created_at > v_now - interval '60 days'),
      'last', (select count(*) from my_a where created_at > v_now - interval '30 days'),
      'steps', jsonb_build_array(
        jsonb_build_object('name', 'Нові резюме', 'count', (select count(*) from recent)),
        jsonb_build_object('name', 'Розгляд', 'count', (select count(*) from recent where v_review is not null and reached >= v_review)),
        jsonb_build_object('name', 'Інтерв’ю', 'count', (select count(*) from recent where v_interview is not null and reached >= v_interview)),
        jsonb_build_object('name', 'Офер', 'count', (select count(*) from recent where v_offer is not null and reached >= v_offer)),
        jsonb_build_object('name', 'Вийшли на роботу', 'count', (select count(*) from recent where stage_kind = 'hired' or (v_hired is not null and reached >= v_hired))))),
    'vacancies', coalesce((
      select jsonb_agg(x.j order by x.prio, x.opened_at) from (
        select jsonb_build_object('id', v.id, 'title', v.title,
                 'place', coalesce(p.name, le.name, v.work_place),
                 'priority', v.priority, 'days', v_today - v.opened_at,
                 'in_selection', (select count(*) from my_a a where a.vacancy_id = v.id and a.stage_kind in ('open', 'offer'))) as j,
               case v.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end as prio, v.opened_at
        from my_v v
        left join public.projects p on p.id = v.project_id
        left join public.legal_entities le on le.id = v.legal_entity_id
        where v.status in ('open', 'on_hold')) x), '[]'),
    'closing', (
      select jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
               'closed', (select count(*) from my_a a where coalesce(a.hired_at, case when a.stage_kind = 'hired' then a.stage_changed_at end) >= m
                                                      and coalesce(a.hired_at, case when a.stage_kind = 'hired' then a.stage_changed_at end) < m + interval '1 month'),
               'hired', (select count(*) from my_a a where a.hired_at >= m and a.hired_at < m + interval '1 month')) order by m)
      from generate_series(date_trunc('month', v_today) - interval '5 months', date_trunc('month', v_today), interval '1 month') m),
    'agenda', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'starts_at', i.starts_at, 'kind', i.kind, 'candidate_id', i.candidate_id,
               'candidate_name', i.candidate_name, 'vacancy_title', i.vacancy_title, 'meet_link', i.meet_link) order by i.starts_at)
      from (select * from my_i where starts_at >= v_now - interval '1 hour' and status in ('scheduled', 'rescheduled') order by starts_at limit 6) i), '[]'),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('name', coalesce(s.name, 'Без джерела'), 'count', x.cnt) order by x.cnt desc)
      from (select src, count(*) as cnt from recent group by src) x
      left join public.sources s on s.id = x.src), '[]'),
    'waiting', (select count(*) from my_a where stage_kind = 'open' and coalesce(stage_changed_at, created_at) < v_now - interval '3 days')
  ) into v_result;
  return v_result;
end $$;
