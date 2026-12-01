-- Дашборд «Джерела»: кількість найнятих по джерелу; фільтр «без джерела» в базі кандидатів
create or replace function public.dashboard_overview(p_vacancy uuid default null, p_from date default null, p_to date default null)
returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_pipeline uuid;
  v_today date := (now() at time zone 'Europe/Kyiv')::date;
  v_result jsonb;
begin
  select id into v_pipeline from public.pipelines where is_default limit 1;

  if to_regclass('pg_temp._dash_a') is null then
    create temp table _dash_a (id uuid primary key, source_id uuid, channel text, stage_kind text, rejection_reason_id uuid,
      reached int, dropped_at uuid) on commit drop;
  end if;
  truncate _dash_a;

  insert into _dash_a
  select a.id, coalesce(a.source_id, c.source_id), c.source_channel, s.kind, a.rejection_reason_id,
         greatest(
           case when s.kind in ('open', 'offer', 'hired') then s.sort_order else 0 end,
           coalesce((select max(hs.sort_order) from public.application_stage_history h
                     join public.pipeline_stages hs on hs.id = h.to_stage_id
                     where h.application_id = a.id and hs.kind in ('open', 'offer', 'hired')), 0)),
         -- етап, на якому кандидат вибув (з якого його перевели у «Відмова» / «Відмовився»)
         case when s.kind in ('rejected', 'withdrawn') then
           (select h.from_stage_id from public.application_stage_history h
            where h.application_id = a.id and h.to_stage_id = a.stage_id
            order by h.changed_at desc limit 1) end
  from public.applications a
  join public.vacancies v on v.id = a.vacancy_id
  join public.pipeline_stages s on s.id = a.stage_id
  left join public.candidates c on c.id = a.candidate_id
  where a.deleted_at is null and v.status <> 'draft'
    and (p_vacancy is null or a.vacancy_id = p_vacancy)
    and (p_from is null or (a.created_at at time zone 'Europe/Kyiv')::date >= p_from)
    and (p_to is null or (a.created_at at time zone 'Europe/Kyiv')::date <= p_to);

  select jsonb_build_object(
    'funnel', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', st.name,
               'reached', (select count(*) from _dash_a d where d.reached >= st.sort_order or d.dropped_at = st.id),
               'rejected_company', (select count(*) from _dash_a d where d.dropped_at = st.id and d.stage_kind = 'rejected'),
               'rejected_candidate', (select count(*) from _dash_a d where d.dropped_at = st.id and d.stage_kind = 'withdrawn'),
               'avg_hours', (
                 select round(avg(extract(epoch from (coalesce(x.next_at, now()) - x.changed_at)) / 3600))
                 from (select h.to_stage_id, h.changed_at,
                              lead(h.changed_at) over (partition by h.application_id order by h.changed_at, h.id) as next_at
                       from public.application_stage_history h
                       join _dash_a d on d.id = h.application_id) x
                 where x.to_stage_id = st.id))
             order by st.sort_order)
      from public.pipeline_stages st
      where st.pipeline_id = v_pipeline and st.is_active and st.kind in ('open', 'offer', 'hired')), '[]'),
    'reasons', coalesce((
      select jsonb_agg(jsonb_build_object('name', coalesce(r.name, 'Причину не вказано'), 'side', x.side, 'count', x.cnt) order by x.cnt desc)
      from (select d.rejection_reason_id, case d.stage_kind when 'withdrawn' then 'candidate' else 'company' end as side, count(*) as cnt
            from _dash_a d where d.stage_kind in ('rejected', 'withdrawn') group by 1, 2) x
      left join public.rejection_reasons r on r.id = x.rejection_reason_id), '[]'),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source_id', x.source_id, 'name', coalesce(src.name, 'Без джерела'), 'color', coalesce(src.color, '#9CA3AF'), 'count', x.cnt,
                                          'apply', x.apply, 'search', x.search, 'hired', x.hired) order by x.cnt desc)
      from (select d.source_id, count(*) as cnt,
                   count(*) filter (where d.channel = 'apply') as apply,
                   count(*) filter (where d.channel = 'search') as search,
                   count(*) filter (where d.stage_kind = 'hired') as hired
            from _dash_a d group by 1) x
      left join public.sources src on src.id = x.source_id), '[]'),
    'open_vacancies', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'title', v.title, 'days', v_today - v.opened_at,
                                          'color', coalesce(le.color, '#9CA3AF')) order by v_today - v.opened_at desc)
      from public.vacancies v
      left join public.legal_entities le on le.id = v.legal_entity_id
      where v.status in ('open', 'on_hold')), '[]'),
    'avg_open_days', (select round(avg(v_today - v.opened_at)) from public.vacancies v where v.status in ('open', 'on_hold'))
  ) into v_result;
  return v_result;
end $$;
revoke execute on function public.dashboard_overview(uuid, date, date) from public, anon;
grant execute on function public.dashboard_overview(uuid, date, date) to authenticated;


-- Пошук кандидатів: p_source_id = нулі — кандидати без джерела
create or replace function public.search_candidates(
  p_query          text    default null,
  p_city           text    default null,
  p_source_id      uuid    default null,
  p_owner_id       uuid    default null,
  p_review_status  text    default null,
  p_deleted        boolean default false,
  p_limit          int     default 50,
  p_offset         int     default 0)
returns table (
  id uuid, full_name text, current_position text, city text, phone text, email text,
  source_id uuid, owner_id uuid, review_status text, updated_at timestamptz, deleted_at timestamptz,
  matched_in text, total_count bigint)
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_query text := nullif(trim(p_query), '');
  v_tsq   tsquery := app.prefix_tsquery(v_query);
  v_phone text := case when v_query ~ '^[+0-9\s()-]+$' then app.normalize_phone(v_query) end;
  v_email text := case when v_query like '%@%' then lower(v_query) end;
  v_city  text := nullif(app.search_text(trim(p_city)), '');
  v_limit int  := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if v_query is null then
    return query
    select c.id, c.full_name, c.current_position, c.city, c.phone, c.email,
           c.source_id, c.owner_id, c.review_status, c.updated_at, c.deleted_at,
           null::text, count(*) over ()
    from public.candidates c
    where (case when p_deleted then c.deleted_at is not null else c.deleted_at is null end)
      and c.merged_into_id is null
      and (v_city is null or app.search_text(c.city) like v_city || '%')
      and (p_source_id is null or c.source_id = p_source_id
           or (p_source_id = '00000000-0000-0000-0000-000000000000' and c.source_id is null))
      and (p_owner_id is null or c.owner_id = p_owner_id)
      and (p_review_status is null or c.review_status = p_review_status)
    order by c.updated_at desc
    limit v_limit offset greatest(coalesce(p_offset, 0), 0);
    return;
  end if;

  return query
  with hits as (
    select c.id as cid, 2.0::real as rank, 'phone'::text as m
      from public.candidates c where v_phone is not null and c.phone_e164 = v_phone
    union all
    select c.id, 2.0, 'email' from public.candidates c where v_email is not null and c.email_norm = v_email
    union all
    select c.id, 1.0 + ts_rank(c.search_tsv, v_tsq), 'profile'
      from public.candidates c where v_tsq is not null and c.search_tsv @@ v_tsq
    union all
    select d.candidate_id, ts_rank(d.text_tsv, v_tsq), 'resume'
      from public.documents d
      where v_tsq is not null and d.candidate_id is not null and d.deleted_at is null and d.text_tsv @@ v_tsq
  ),
  best as (
    select h.cid, max(h.rank) as rank, (array_agg(h.m order by h.rank desc))[1] as m
    from hits h group by h.cid
  )
  select c.id, c.full_name, c.current_position, c.city, c.phone, c.email,
         c.source_id, c.owner_id, c.review_status, c.updated_at, c.deleted_at,
         b.m, count(*) over ()
  from best b
  join public.candidates c on c.id = b.cid
  where (case when p_deleted then c.deleted_at is not null else c.deleted_at is null end)
    and c.merged_into_id is null
    and (v_city is null or app.search_text(c.city) like v_city || '%')
    and (p_source_id is null or c.source_id = p_source_id
           or (p_source_id = '00000000-0000-0000-0000-000000000000' and c.source_id is null))
    and (p_owner_id is null or c.owner_id = p_owner_id)
    and (p_review_status is null or c.review_status = p_review_status)
  order by b.rank desc, c.updated_at desc
  limit v_limit offset greatest(coalesce(p_offset, 0), 0);
end $$;
