-- Прискорення правил доступу (RLS).
-- Раніше перевірка прав («чи бачить користувач цей запис») запускалась окремо для КОЖНОГО рядка
-- через функції SECURITY DEFINER, які не вбудовуються в запит. На 30 000 кандидатів список
-- відкривався ~4 с, аналітика дашборду — хвилини.
-- Тепер:
--   • перевірка дозволу «бачу все» рахується ОДИН раз на запит: (select app.permission_scope(...));
--   • дочірні таблиці (нотатки, досвід, співбесіди, історія етапів…) перевіряють батьківський запис
--     звичайним підзапитом exists — його правила вже швидкі, а простір (KAN / HomeHub)
--     перевіряє обмежувальна політика *_workspace батьківської таблиці.
-- Права ті самі; змінюється лише спосіб обчислення.

-- Кандидати
alter policy candidates_select on public.candidates using (
  (deleted_at is null and ((select app.permission_scope('candidates.read')) = 'all'
                           or app.candidate_in_scope('candidates.read', id, owner_id)))
  or (deleted_at is not null and (select app.has_permission('candidates.restore')))
);

-- Відгуки (кандидат у вакансії)
alter policy applications_select on public.applications using (
  deleted_at is null and ((select app.permission_scope('applications.read')) = 'all'
                          or app.application_in_scope('applications.read', recruiter_id, vacancy_id))
);

-- Вакансії
alter policy vacancies_select on public.vacancies using (
  deleted_at is null and ((select app.permission_scope('vacancies.read')) = 'all'
                          or app.vacancy_in_scope('vacancies.read', recruiter_id, hiring_manager_id))
);

-- Дочірні записи кандидата: видно, якщо видно самого (не видаленого) кандидата
alter policy candidate_experience_select on public.candidate_experience using (
  exists (select 1 from public.candidates c where c.id = candidate_experience.candidate_id and c.deleted_at is null));
alter policy candidate_education_select on public.candidate_education using (
  exists (select 1 from public.candidates c where c.id = candidate_education.candidate_id and c.deleted_at is null));
alter policy candidate_photos_select on public.candidate_photos using (
  exists (select 1 from public.candidates c where c.id = candidate_photos.candidate_id and c.deleted_at is null));
alter policy consents_select on public.consents using (
  exists (select 1 from public.candidates c where c.id = consents.candidate_id and c.deleted_at is null));
alter policy talent_pool_select on public.talent_pool using (
  exists (select 1 from public.candidates c where c.id = talent_pool.candidate_id and c.deleted_at is null));
alter policy notes_select on public.notes using (
  deleted_at is null
  and exists (select 1 from public.candidates c where c.id = notes.candidate_id and c.deleted_at is null));
alter policy adaptation_surveys_select on public.adaptation_surveys using (
  (select app.has_permission('applications.read'))
  and exists (select 1 from public.candidates c where c.id = adaptation_surveys.candidate_id and c.deleted_at is null));
alter policy email_messages_select on public.email_messages using (
  (select app.is_super_admin())
  or ((select app.has_permission('email.read'))
      and exists (select 1 from public.candidates c where c.id = email_messages.candidate_id and c.deleted_at is null)
      and (sent_by = (select auth.uid()) or app.owns_email_account(account_id)))
);

-- Документи (резюме): без кандидата — свої або «бачу всіх кандидатів»; з кандидатом — якщо видно кандидата
alter policy documents_select on public.documents using (
  deleted_at is null and (
    (candidate_id is null and (uploaded_by = (select auth.uid()) or (select app.has_permission_all('candidates.read'))))
    or (candidate_id is not null
        and exists (select 1 from public.candidates c where c.id = documents.candidate_id and c.deleted_at is null)))
);
alter policy parse_results_select on public.parse_results using (
  exists (select 1 from public.documents d where d.id = parse_results.document_id));

-- Дочірні записи відгуку: видно, якщо видно сам відгук
alter policy stage_history_select on public.application_stage_history using (
  exists (select 1 from public.applications a where a.id = application_stage_history.application_id));
alter policy interviews_select on public.interviews using (
  exists (select 1 from public.applications a where a.id = interviews.application_id));
alter policy hr_handoffs_select on public.hr_handoffs using (
  exists (select 1 from public.applications a where a.id = hr_handoffs.application_id));
alter policy it_requests_select on public.it_requests using (
  exists (select 1 from public.applications a where a.id = it_requests.application_id));
alter policy participants_select on public.interview_participants using (
  exists (select 1 from public.interviews i where i.id = interview_participants.interview_id));

alter policy students_select on public.students using ((select app.has_permission('candidates.read')));


-- Аналітика дашборду: час на етапах рахується один раз, а не окремо для кожного етапу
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

  -- Час на кожному етапі (до наступного переходу) — рахуємо один раз для всіх етапів
  if to_regclass('pg_temp._dash_h') is null then
    create temp table _dash_h (to_stage_id uuid, hours numeric) on commit drop;
  end if;
  truncate _dash_h;
  insert into _dash_h
  select x.to_stage_id, extract(epoch from (coalesce(x.next_at, now()) - x.changed_at)) / 3600
  from (select h.to_stage_id, h.changed_at,
               lead(h.changed_at) over (partition by h.application_id order by h.changed_at, h.id) as next_at
        from public.application_stage_history h
        join _dash_a d on d.id = h.application_id) x;
  analyze _dash_a;
  analyze _dash_h;

  select jsonb_build_object(
    'funnel', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', st.name,
               'reached', (select count(*) from _dash_a d where d.reached >= st.sort_order or d.dropped_at = st.id),
               'rejected_company', (select count(*) from _dash_a d where d.dropped_at = st.id and d.stage_kind = 'rejected'),
               'rejected_candidate', (select count(*) from _dash_a d where d.dropped_at = st.id and d.stage_kind = 'withdrawn'),
               'avg_hours', (select round(avg(x.hours)) from _dash_h x where x.to_stage_id = st.id))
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

-- Холодна база: починаємо з відмов (а не з усієї бази кандидатів) — у десятки разів менше рядків
create or replace function public.cold_base(p_q text default null, p_tag text default null, p_limit int default 200)
returns table (candidate_id uuid, full_name text, current_position text, city text, phone text, tags text[], skills text[],
               last_vacancy text, last_reason text, side text, closed_at timestamptz, in_pool boolean)
language sql stable security invoker set search_path = '' as $$
  with words as (
    select distinct lower(w) as w
    from regexp_split_to_table(coalesce(p_q, ''), '\s+') w
    where length(w) >= 2
  ),
  last as (
    select distinct on (a.candidate_id) a.candidate_id, v.title, r.name as reason, s.kind as side, a.closed_at
    from public.applications a
    join public.pipeline_stages s on s.id = a.stage_id
    join public.vacancies v on v.id = a.vacancy_id
    left join public.rejection_reasons r on r.id = a.rejection_reason_id
    where a.deleted_at is null and s.kind in ('rejected', 'withdrawn')
    order by a.candidate_id, a.closed_at desc nulls last
  )
  select c.id, c.full_name, c.current_position, c.city, c.phone, c.tags, c.skills,
         last.title, last.reason, last.side, last.closed_at,
         exists (select 1 from public.talent_pool tp where tp.candidate_id = c.id and tp.removed_at is null)
  from last
  join public.candidates c on c.id = last.candidate_id
  where c.deleted_at is null
    and not exists (select 1 from public.applications a join public.pipeline_stages s on s.id = a.stage_id
                    where a.candidate_id = c.id and a.deleted_at is null and a.closed_at is null and s.kind in ('open', 'offer'))
    and (p_tag is null or p_tag = any (c.tags))
    and not exists (
      select 1 from words wd
      where lower(concat_ws(' ', c.full_name, c.current_position, c.city, c.email, c.phone, c.summary,
                            array_to_string(c.tags || c.skills, ' '), last.reason, last.title,
                            (select string_agg(v2.title, ' ') from public.applications a2
                               join public.vacancies v2 on v2.id = a2.vacancy_id
                               where a2.candidate_id = c.id and a2.deleted_at is null))) not like '%' || wd.w || '%'
        and not exists (select 1 from public.documents d
                        where d.candidate_id = c.id and d.deleted_at is null
                          and lower(coalesce(d.extracted_text, '')) like '%' || wd.w || '%'))
  order by last.closed_at desc nulls last
  limit least(greatest(p_limit, 1), 500)
$$;
