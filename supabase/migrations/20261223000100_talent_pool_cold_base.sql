-- =====================================================================
-- Перспективні кандидати (кадровий резерв) і «холодна» база відмовлених.
-- Теги кандидатів; підбір підходящих кандидатів до нової вакансії.
-- =====================================================================
alter table public.candidates add column tags text[] not null default '{}';
create index ix_candidates_tags on public.candidates using gin (tags);
comment on column public.candidates.tags is 'Теги кандидата (напр. «прораб», «AutoCAD», «вахта») — для пошуку і підбору.';

create table public.talent_pool (
  id               uuid primary key default gen_random_uuid(),
  candidate_id     uuid not null references public.candidates(id) on delete cascade,
  workspace_id     uuid not null default app.current_workspace() references public.workspaces(id),
  target_role      text check (target_role is null or length(target_role) <= 200),
  reason           text check (reason is null or length(reason) <= 2000),
  from_vacancy_id  uuid references public.vacancies(id) on delete set null,
  added_by         uuid references public.profiles(id) on delete set null default auth.uid(),
  added_at         timestamptz not null default now(),
  removed_at       timestamptz,
  removed_by       uuid references public.profiles(id) on delete set null,
  removed_reason   text check (removed_reason is null or length(removed_reason) <= 500)
);
comment on table public.talent_pool is 'Перспективні кандидати: хороші, але не під поточну пропозицію. Записи не видаляються — це історія.';
create unique index ux_talent_pool_active on public.talent_pool (candidate_id) where removed_at is null;
create index ix_talent_pool_ws on public.talent_pool (workspace_id, added_at desc);

alter table public.talent_pool enable row level security;
grant select, insert, update on public.talent_pool to authenticated;
grant all on public.talent_pool to service_role;
create policy talent_pool_select on public.talent_pool for select to authenticated
  using (app.can_read_candidate_id(candidate_id));
create policy talent_pool_insert on public.talent_pool for insert to authenticated
  with check (app.has_permission('candidates.update') and app.can_read_candidate_id(candidate_id));
create policy talent_pool_update on public.talent_pool for update to authenticated
  using (app.has_permission('candidates.update') and app.can_read_candidate_id(candidate_id));
create policy talent_pool_workspace on public.talent_pool as restrictive for all to authenticated
  using (workspace_id = any ((select app.visible_workspaces())::uuid[]))
  with check (app.member_of(workspace_id));

-- «Холодна» база: кандидати з відмовою (нашою чи їхньою), які зараз ніде не в роботі
create or replace function public.cold_base(p_q text default null, p_tag text default null, p_limit int default 200)
returns table (candidate_id uuid, full_name text, current_position text, city text, phone text, tags text[], skills text[],
               last_vacancy text, last_reason text, side text, closed_at timestamptz, in_pool boolean)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.full_name, c.current_position, c.city, c.phone, c.tags, c.skills,
         last.title, last.reason, last.side, last.closed_at,
         exists (select 1 from public.talent_pool tp where tp.candidate_id = c.id and tp.removed_at is null)
  from public.candidates c
  cross join lateral (
    select v.title, r.name as reason, s.kind as side, a.closed_at
    from public.applications a
    join public.pipeline_stages s on s.id = a.stage_id
    join public.vacancies v on v.id = a.vacancy_id
    left join public.rejection_reasons r on r.id = a.rejection_reason_id
    where a.candidate_id = c.id and a.deleted_at is null and s.kind in ('rejected', 'withdrawn')
    order by a.closed_at desc nulls last limit 1) last
  where c.deleted_at is null
    and not exists (select 1 from public.applications a join public.pipeline_stages s on s.id = a.stage_id
                    where a.candidate_id = c.id and a.deleted_at is null and a.closed_at is null and s.kind in ('open', 'offer'))
    and (p_tag is null or p_tag = any (c.tags))
    and (p_q is null or c.full_name ilike '%' || p_q || '%' or c.current_position ilike '%' || p_q || '%'
         or exists (select 1 from unnest(c.tags || c.skills) t where t ilike '%' || p_q || '%'))
  order by last.closed_at desc nulls last
  limit least(greatest(p_limit, 1), 500)
$$;
revoke execute on function public.cold_base(text, text, int) from public, anon;
grant execute on function public.cold_base(text, text, int) to authenticated;

-- Підбір до вакансії: кандидати з резерву і холодної бази, чия посада/навички/теги
-- збігаються зі словами з назви і вимог вакансії
create or replace function public.suggest_for_vacancy(p_vacancy uuid)
returns table (candidate_id uuid, full_name text, current_position text, city text, tags text[], origin text, score int, matched text[])
language sql stable security invoker set search_path = '' as $$
  with v as (
    select id, title, coalesce(requirements, '') as req from public.vacancies where id = p_vacancy and deleted_at is null
  ),
  words as (
    select distinct left(w, 5) as stem
    from v, regexp_split_to_table(lower(v.title || ' ' || v.req), '[^[:alnum:]+#]+') w
    where length(w) >= 4
      and w not in ('досвід', 'роботи', 'робота', 'знання', 'вміння', 'бажано', 'наявність', 'років', 'вища', 'освіта',
                    'опыт', 'работы', 'знание', 'умение', 'with', 'experience')
  ),
  pool as (
    select tp.candidate_id, 'pool'::text as origin, coalesce(tp.target_role, '') as extra
    from public.talent_pool tp where tp.removed_at is null
    union all
    select cb.candidate_id, 'cold', '' from public.cold_base(null, null, 500) cb
    where not cb.in_pool
  ),
  scored as (
    select p.candidate_id, p.origin,
           array_agg(distinct wd.stem) as matched
    from pool p
    join public.candidates c on c.id = p.candidate_id and c.deleted_at is null
    join words wd on lower(coalesce(c.current_position, '') || ' ' || p.extra || ' '
                           || array_to_string(c.tags || c.skills, ' ') || ' ' || coalesce(c.summary, '')) like '%' || wd.stem || '%'
    where not exists (select 1 from public.applications a where a.candidate_id = p.candidate_id and a.vacancy_id = p_vacancy and a.deleted_at is null)
    group by p.candidate_id, p.origin
  )
  select c.id, c.full_name, c.current_position, c.city, c.tags, s.origin, cardinality(s.matched), s.matched
  from scored s join public.candidates c on c.id = s.candidate_id
  order by cardinality(s.matched) desc, (s.origin = 'pool') desc, c.updated_at desc
  limit 15
$$;
revoke execute on function public.suggest_for_vacancy(uuid) from public, anon;
grant execute on function public.suggest_for_vacancy(uuid) to authenticated;

-- Пункти меню
insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select 'Перспективні кандидати', 'star', 4, 'system', 'talent_pool', 'candidates.read', false
where not exists (select 1 from public.menu_items where target_ref = 'talent_pool');
insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select 'Холодна база', 'snowflake', 5, 'system', 'cold_base', 'candidates.read', false
where not exists (select 1 from public.menu_items where target_ref = 'cold_base');
update public.menu_items m set sort_order = x.ord
from (values ('dashboard', 1), ('candidates', 2), ('resume_bank', 3), ('talent_pool', 4), ('cold_base', 5),
             ('vacancies', 7), ('pipeline', 8), ('calendar', 9), ('inbox', 11), ('recruiters', 12),
             ('reports', 13), ('templates', 14), ('settings', 15), ('builder', 16)) as x(ref, ord)
where m.target_type = 'system' and m.target_ref = x.ref;
