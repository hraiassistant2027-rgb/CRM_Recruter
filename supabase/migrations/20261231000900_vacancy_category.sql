-- =====================================================================
-- Категорії вакансій: «Робочі спеціальності» (worker) і «Офісні» (office).
-- 1) Категорія у вакансії (обов'язкова) і в кандидата (заповнюється сама з першої вакансії).
-- 2) Шаблон етапів для кожної категорії: нова вакансія отримує свій набір етапів.
--    Новий етап «Медогляд і документи» — лише для робочих спеціальностей.
-- 3) Поля картки кандидата можна прив'язати до категорії (для робочих — розряд, допуски тощо).
-- 4) Аналітика: фільтр за категорією і показник «Не вийшли на роботу».
-- Нічого не видаляється: наявні вакансії отримують категорію за місцем роботи
-- (на об'єкті → робоча, інакше → офісна), її можна змінити у вакансії.
-- =====================================================================

-- 1. Категорія вакансії і кандидата
alter table public.vacancies
  add column category text not null default 'office' check (category in ('worker', 'office'));
comment on column public.vacancies.category is 'Категорія: worker — робочі спеціальності, office — офісні.';
update public.vacancies set category = 'worker' where work_place = 'site';
create index ix_vacancies_category on public.vacancies (category) where deleted_at is null;

alter table public.candidates
  add column category text check (category in ('worker', 'office'));
comment on column public.candidates.category is 'Категорія кандидата (робочий / офісний). Якщо не задана — береться з першої вакансії.';
update public.candidates c set category = x.category
from (select distinct on (a.candidate_id) a.candidate_id, v.category
      from public.applications a join public.vacancies v on v.id = a.vacancy_id
      order by a.candidate_id, a.created_at) x
where x.candidate_id = c.id and c.category is null;
create index ix_candidates_category on public.candidates (category) where deleted_at is null;

-- Кандидат без категорії отримує категорію вакансії, до якої його додали
create or replace function app.candidate_category_from_vacancy() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.candidates c set category = v.category
  from public.vacancies v
  where v.id = new.vacancy_id and c.id = new.candidate_id and c.category is null;
  return new;
end $$;
create trigger trg_applications_candidate_category after insert on public.applications
  for each row execute function app.candidate_category_from_vacancy();

-- 2. Шаблон етапів для категорії
create table public.category_hidden_stages (
  category  text not null check (category in ('worker', 'office')),
  stage_id  uuid not null references public.pipeline_stages(id) on delete cascade,
  primary key (category, stage_id)
);
comment on table public.category_hidden_stages is 'Етапи, вимкнені за замовчуванням для нових вакансій цієї категорії.';
alter table public.category_hidden_stages enable row level security;
revoke all on public.category_hidden_stages from anon;
grant select, insert, delete on public.category_hidden_stages to authenticated;
grant all on public.category_hidden_stages to service_role;
create policy category_hidden_stages_select on public.category_hidden_stages for select to authenticated
  using (app.is_active_user());
create policy category_hidden_stages_insert on public.category_hidden_stages for insert to authenticated
  with check (app.has_permission('settings.manage'));
create policy category_hidden_stages_delete on public.category_hidden_stages for delete to authenticated
  using (app.has_permission('settings.manage'));
create trigger trg_category_hidden_stages_check before insert on public.category_hidden_stages
  for each row execute function app.check_hidden_stage();

-- Нова вакансія (або зміна категорії) — набір етапів із шаблону категорії.
-- Етапи, на яких у вакансії вже є кандидати, не вимикаються.
create or replace function app.apply_category_stages() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.category is not distinct from old.category then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    delete from public.vacancy_hidden_stages where vacancy_id = new.id;
  end if;
  insert into public.vacancy_hidden_stages (vacancy_id, stage_id)
  select new.id, ch.stage_id
  from public.category_hidden_stages ch
  join public.pipeline_stages s on s.id = ch.stage_id and s.pipeline_id = new.pipeline_id
  where ch.category = new.category
    and not exists (select 1 from public.applications a
                    where a.vacancy_id = new.id and a.stage_id = ch.stage_id and a.deleted_at is null)
  on conflict do nothing;
  return new;
end $$;
create trigger trg_vacancies_category_stages after insert or update of category on public.vacancies
  for each row execute function app.apply_category_stages();

-- Етап «Медогляд і документи» — після останнього робочого етапу (перед офером)
do $$
declare
  v_pipeline uuid;
  v_order int;
  v_id uuid;
begin
  select id into v_pipeline from public.pipelines where is_default;
  if v_pipeline is null or exists (select 1 from public.pipeline_stages where pipeline_id = v_pipeline and code = 'medical_docs') then
    return;
  end if;
  select coalesce(max(sort_order), 0) + 1 into v_order from public.pipeline_stages
   where pipeline_id = v_pipeline and kind = 'open' and archived_at is null;
  update public.pipeline_stages set sort_order = sort_order + 1 where pipeline_id = v_pipeline and sort_order >= v_order;
  insert into public.pipeline_stages (pipeline_id, code, name, color, sort_order, kind, sla_days)
  values (v_pipeline, 'medical_docs', 'Медогляд і документи', '#14B8A6', v_order, 'open', 5)
  returning id into v_id;
  -- Офісним вакансіям цей етап не потрібен (уже відкриті вакансії теж)
  insert into public.category_hidden_stages (category, stage_id) values ('office', v_id);
  insert into public.vacancy_hidden_stages (vacancy_id, stage_id)
  select id, v_id from public.vacancies where category = 'office' on conflict do nothing;
  -- Для робочих спеціальностей за замовчуванням коротша воронка (лише для нових вакансій)
  insert into public.category_hidden_stages (category, stage_id)
  select 'worker', id from public.pipeline_stages
  where pipeline_id = v_pipeline and code in ('resume_processed', 'repeat_interview') and archived_at is null
  on conflict do nothing;
end $$;

-- 3. Поле картки — для всіх або лише для однієї категорії
alter table public.fields
  add column category text check (category in ('worker', 'office'));
comment on column public.fields.category is 'Поле показується лише кандидатам/вакансіям цієї категорії; null — усім.';

create or replace function public.builder_set_field_category(p_id uuid, p_category text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_permission('builder.edit') then
    raise exception 'Немає права працювати в конструкторі' using errcode = 'insufficient_privilege';
  end if;
  if p_category is not null and p_category not in ('worker', 'office') then
    raise exception 'Невідома категорія' using errcode = '22023';
  end if;
  update public.fields set category = p_category where id = p_id and not is_system;
  if not found then
    raise exception 'Поле не знайдено' using errcode = 'P0002';
  end if;
end $$;
revoke execute on function public.builder_set_field_category(uuid, text) from public, anon;
grant execute on function public.builder_set_field_category(uuid, text) to authenticated;

-- Стартові поля картки кандидата для робочих спеціальностей
insert into public.fields (entity_id, code, name, type, options, help_text, sort_order, category)
select e.id, f.code, f.name, f.type, f.options::jsonb, f.help,
       coalesce((select max(sort_order) from public.fields where entity_id = e.id), 0) + f.ord, 'worker'
from public.entities e
cross join (values
  ('w_grade',        'Розряд',                          'select',      '["1","2","3","4","5","6"]', null, 1),
  ('w_permits',      'Допуски',                         'multiselect', '["Роботи на висоті","Електробезпека","Зварювальні роботи","Стропальник","Вантажопідйомні механізми","Пожежна безпека"]',
                     'Можна додати свої варіанти в конструкторі', 2),
  ('w_licenses',     'Посвідчення',                     'text',        '[]', 'Наприклад: водійське кат. C, кранівника, тракториста', 3),
  ('w_site_exp',     'Досвід на об''єктах',             'long_text',   '[]', 'Які об''єкти, яка робота, скільки років', 4),
  ('w_travel',       'Готовий до відряджень',           'boolean',     '[]', null, 5),
  ('w_housing',      'Потрібне проживання',             'boolean',     '[]', null, 6),
  ('w_citizenship',  'Громадянство',                    'text',        '[]', null, 7)
) as f(code, name, type, options, help, ord)
where e.code = 'candidates'
on conflict (entity_id, code) do nothing;

create or replace function public.analytics_report(
  p_from date,
  p_to date,
  p_recruiter uuid default null,
  p_entity uuid default null,
  p_project uuid default null,
  p_class text default null,
  p_category text default null
) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_start timestamptz := (p_from::timestamp) at time zone 'Europe/Kyiv';
  v_end   timestamptz := ((p_to + 1)::timestamp) at time zone 'Europe/Kyiv';
  v_today date := (now() at time zone 'Europe/Kyiv')::date;
  v_bucket text := case when p_to - p_from > 92 then 'month' else 'week' end;
  v_pipeline uuid;
  v_manager_order int;
  v_offer_order int;
  v_result jsonb;
begin
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Невірний період' using errcode = '22023';
  end if;
  if p_to - p_from > 1100 then
    raise exception 'Період не більше 3 років' using errcode = '22023';
  end if;

  select id into v_pipeline from public.pipelines where is_default limit 1;
  select min(sort_order) into v_manager_order from public.pipeline_stages where pipeline_id = v_pipeline and code = 'manager_interview';
  select min(sort_order) into v_offer_order from public.pipeline_stages where pipeline_id = v_pipeline and kind = 'offer';

  if to_regclass('pg_temp._an_v') is null then
  create temp table _an_v (id uuid primary key, recruiter_id uuid, status text, opened_at date, closed_at date, deadline date) on commit drop;
  create temp table _an_a (id uuid primary key, vacancy_id uuid, candidate_id uuid, source_id uuid, recruiter_id uuid,
    created_at timestamptz, hired_at timestamptz, stage_kind text, rejection_reason_id uuid, reached int) on commit drop;
  end if;
  truncate _an_v, _an_a;

  -- Вакансії за фільтрами (без чернеток)
  insert into _an_v
  select v.id, v.recruiter_id, v.status, v.opened_at, v.closed_at,
         greatest(v.opened_at, coalesce(v.request_adjusted_at, v.opened_at))
           + coalesce(v.planned_close_days, case v.difficulty_class when 'A' then 30 when 'B' then 45 when 'C' then 90 when 'D' then 180 end)
  from public.vacancies v
  where v.status <> 'draft'
    and (p_recruiter is null or v.recruiter_id = p_recruiter)
    and (p_entity is null or v.legal_entity_id = p_entity)
    and (p_project is null or v.project_id = p_project)
    and (p_class is null or v.difficulty_class = p_class)
    and (p_category is null or v.category = p_category);

  -- Усі відгуки цих вакансій; reached — найдальший етап, до якого кандидат доходив (без відмов)
  insert into _an_a
  select a.id, a.vacancy_id, a.candidate_id, coalesce(a.source_id, c.source_id), vv.recruiter_id, a.created_at, a.hired_at, s.kind,
         a.rejection_reason_id,
         greatest(
           case when s.kind in ('open', 'offer', 'hired') then s.sort_order else 0 end,
           coalesce((select max(hs.sort_order) from public.application_stage_history h
                     join public.pipeline_stages hs on hs.id = h.to_stage_id
                     where h.application_id = a.id and hs.kind in ('open', 'offer', 'hired')), 0))
  from public.applications a
  join _an_v vv on vv.id = a.vacancy_id
  join public.pipeline_stages s on s.id = a.stage_id
  left join public.candidates c on c.id = a.candidate_id
  where a.deleted_at is null;

  select jsonb_build_object(
    'bucket', v_bucket,
    'kpi', jsonb_build_object(
      'new_candidates', (select count(*) from public.candidates c
                         where c.deleted_at is null and c.merged_into_id is null and c.created_at >= v_start and c.created_at < v_end
                           and (p_recruiter is null or c.created_by = p_recruiter) and (p_category is null or c.category = p_category)),
      'applications', (select count(*) from _an_a where created_at >= v_start and created_at < v_end),
      'interviews', (select count(*) from public.interviews i join _an_a a on a.id = i.application_id
                     where i.starts_at >= v_start and i.starts_at < least(v_end, now()) and i.status not in ('cancelled', 'no_show')),
      'offers', (select count(distinct h.application_id) from public.application_stage_history h
                 join public.pipeline_stages hs on hs.id = h.to_stage_id and hs.kind = 'offer'
                 join _an_a a on a.id = h.application_id
                 where h.changed_at >= v_start and h.changed_at < v_end),
      'hires', (select count(*) from _an_a where stage_kind = 'hired' and hired_at >= v_start and hired_at < v_end),
      'avg_days_to_hire', (select round(avg(extract(epoch from hired_at - created_at) / 86400)) from _an_a
                           where stage_kind = 'hired' and hired_at >= v_start and hired_at < v_end),
      'vacancies_opened', (select count(*) from _an_v where opened_at between p_from and p_to),
      'vacancies_closed', (select count(*) from _an_v where status = 'closed' and closed_at between p_from and p_to),
      'avg_close_days', (select round(avg(closed_at - opened_at)) from _an_v where status = 'closed' and closed_at between p_from and p_to),
      'open_now', (select count(*) from _an_v where status in ('open', 'on_hold')),
      'overdue_now', (select count(*) from _an_v where status in ('open', 'on_hold') and deadline < v_today),
      -- Не вийшли на роботу: дійшли до оферу, але потім відмовилися (відгуки, створені в періоді)
      'no_show', (select count(*) from _an_a where stage_kind = 'withdrawn' and v_offer_order is not null and reached >= v_offer_order
                    and created_at >= v_start and created_at < v_end)
    ),
    -- Воронка: скільки відгуків, створених у періоді, дійшли до кожного етапу
    'funnel', coalesce((
      select jsonb_agg(jsonb_build_object('name', s.name, 'color', s.color, 'kind', s.kind,
               'count', (select count(*) from _an_a a where a.created_at >= v_start and a.created_at < v_end
                           and (a.reached >= s.sort_order or (s.sort_order = (select min(sort_order) from public.pipeline_stages where pipeline_id = v_pipeline)))))
             order by s.sort_order)
      from public.pipeline_stages s
      where s.pipeline_id = v_pipeline and s.is_active and s.kind in ('open', 'offer', 'hired')
        and (p_category is null or not exists (select 1 from public.category_hidden_stages ch
                                               where ch.category = p_category and ch.stage_id = s.id))), '[]'),
    'rejections', coalesce((
      select jsonb_agg(jsonb_build_object('name', coalesce(r.name, 'Без причини'), 'side', coalesce(r.side, x.side), 'count', x.cnt) order by x.cnt desc)
      from (select a.rejection_reason_id, case a.stage_kind when 'withdrawn' then 'candidate' else 'company' end as side, count(*) as cnt
            from _an_a a where a.stage_kind in ('rejected', 'withdrawn') and a.created_at >= v_start and a.created_at < v_end
            group by 1, 2) x
      left join public.rejection_reasons r on r.id = x.rejection_reason_id), '[]'),
    -- Джерела: прихід кандидатів і що з ними стало далі
    'sources', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.hires desc, t.applications desc, t.candidates desc)
      from (
        select coalesce(src.name, 'Без джерела') as name, coalesce(src.color, '#D1D5DB') as color,
               coalesce(cc.cnt, 0) as candidates, coalesce(aa.apps, 0) as applications, coalesce(aa.manager, 0) as manager,
               coalesce(aa.offers, 0) as offers, coalesce(aa.hires, 0) as hires
        from (select coalesce(c.source_id, '00000000-0000-0000-0000-000000000000'::uuid) as source_id, count(*) as cnt from public.candidates c
              where c.deleted_at is null and c.merged_into_id is null and c.created_at >= v_start and c.created_at < v_end
                and (p_recruiter is null or c.created_by = p_recruiter) and (p_category is null or c.category = p_category)
              group by 1) cc
        full join (select coalesce(a.source_id, '00000000-0000-0000-0000-000000000000'::uuid) as source_id, count(*) as apps,
                          count(*) filter (where v_manager_order is not null and a.reached >= v_manager_order) as manager,
                          count(*) filter (where v_offer_order is not null and a.reached >= v_offer_order) as offers,
                          count(*) filter (where a.stage_kind = 'hired') as hires
                   from _an_a a where a.created_at >= v_start and a.created_at < v_end
                   group by 1) aa on aa.source_id = cc.source_id
        left join public.sources src on src.id = coalesce(cc.source_id, aa.source_id)
      ) t), '[]'),
    -- Рекрутери
    'recruiters', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.hires desc, t.name)
      from (
        select p.id, p.full_name as name,
               (select count(*) from _an_v v where v.recruiter_id = p.id and v.status in ('open', 'on_hold')) as open_now,
               (select count(*) from _an_v v where v.recruiter_id = p.id and v.status in ('open', 'on_hold') and v.deadline < v_today) as overdue,
               (select count(*) from _an_v v where v.recruiter_id = p.id and v.status = 'closed' and v.closed_at between p_from and p_to) as closed,
               (select round(avg(v.closed_at - v.opened_at)) from _an_v v where v.recruiter_id = p.id and v.status = 'closed' and v.closed_at between p_from and p_to) as avg_close_days,
               (select count(*) from public.candidates c where c.created_by = p.id and (p_category is null or c.category = p_category) and c.deleted_at is null and c.created_at >= v_start and c.created_at < v_end) as candidates,
               (select count(*) from public.interviews i join _an_a a on a.id = i.application_id
                where a.recruiter_id = p.id and i.starts_at >= v_start and i.starts_at < least(v_end, now()) and i.status not in ('cancelled', 'no_show')) as interviews,
               (select count(*) from _an_a a where a.recruiter_id = p.id and a.stage_kind = 'hired' and a.hired_at >= v_start and a.hired_at < v_end) as hires
        from public.profiles p
        where p.id in (select recruiter_id from _an_v where recruiter_id is not null)
           or (p_recruiter is not null and p.id = p_recruiter)
      ) t), '[]'),
    -- Динаміка по тижнях або місяцях
    'dynamics', coalesce((
      select jsonb_agg(jsonb_build_object(
               'period', b::date,
               'opened', (select count(*) from _an_v v where date_trunc(v_bucket, v.opened_at) = b),
               'closed', (select count(*) from _an_v v where v.status = 'closed' and date_trunc(v_bucket, v.closed_at) = b),
               'hires', (select count(*) from _an_a a where a.stage_kind = 'hired' and date_trunc(v_bucket, (a.hired_at at time zone 'Europe/Kyiv')) = b),
               'candidates', (select count(*) from public.candidates c where c.deleted_at is null and c.merged_into_id is null
                                and (p_recruiter is null or c.created_by = p_recruiter) and (p_category is null or c.category = p_category)
                                and date_trunc(v_bucket, (c.created_at at time zone 'Europe/Kyiv')) = b))
             order by b)
      from generate_series(date_trunc(v_bucket, p_from::timestamp), date_trunc(v_bucket, p_to::timestamp),
                           case v_bucket when 'month' then interval '1 month' else interval '1 week' end) b), '[]')
  ) into v_result;

  return v_result;
end $$;
drop function if exists public.analytics_report(date, date, uuid, uuid, uuid, text);
revoke execute on function public.analytics_report(date, date, uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.analytics_report(date, date, uuid, uuid, uuid, text, text) to authenticated, service_role;
comment on function public.analytics_report is 'Аналітика рекрутингу за період; p_category — робочі (worker) / офісні (office).';

-- 5. Пошук кандидатів: фільтр за категорією
drop function if exists public.search_candidates(text, text, uuid, uuid, text, boolean, int, int);
create or replace function public.search_candidates(
  p_query          text    default null,
  p_city           text    default null,
  p_source_id      uuid    default null,
  p_owner_id       uuid    default null,
  p_review_status  text    default null,
  p_deleted        boolean default false,
  p_limit          int     default 50,
  p_offset         int     default 0,
  p_category       text    default null)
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
      and (p_category is null or c.category = p_category)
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
      and (p_category is null or c.category = p_category)
  order by b.rank desc, c.updated_at desc
  limit v_limit offset greatest(coalesce(p_offset, 0), 0);
end $$;
revoke execute on function public.search_candidates(text, text, uuid, uuid, text, boolean, int, int, text) from public, anon;
grant execute on function public.search_candidates(text, text, uuid, uuid, text, boolean, int, int, text) to authenticated, service_role;
