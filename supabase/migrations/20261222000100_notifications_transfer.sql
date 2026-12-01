-- =====================================================================
-- Сповіщення (дзвіночок), нагадування про «завислих» кандидатів,
-- передача кандидата іншому рекрутеру.
-- =====================================================================
create table public.notifications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  workspace_id  uuid references public.workspaces(id),
  kind          text not null check (kind in ('stuck', 'transfer', 'adaptation', 'info')),
  title         text not null,
  body          text,
  link          text check (link is null or link ~ '^/[^/]'),
  dedupe_key    text,
  created_at    timestamptz not null default now(),
  read_at       timestamptz,
  unique (user_id, dedupe_key)
);
comment on table public.notifications is 'Сповіщення користувачам CRM (дзвіночок у шапці).';
create index ix_notifications_user on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant all on public.notifications to service_role;
create policy notifications_own_select on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_own_update on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_own_delete on public.notifications for delete to authenticated using (user_id = auth.uid());

-- Нагадування: кандидат на етапі довше за норму днів → сповіщення відповідальному рекрутеру.
-- Одне нагадування на кандидата і етап (повторно — лише після переходу на інший етап).
create or replace function public.generate_stuck_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare v_count int;
begin
  if auth.uid() is null or not app.is_active_user() then return 0; end if;
  with stuck as (
    select a.id, a.stage_id, a.candidate_id, c.full_name, s.name as stage_name, s.sla_days, v.title, v.workspace_id,
           coalesce(a.recruiter_id, v.recruiter_id) as recruiter,
           floor(extract(epoch from now() - a.stage_changed_at) / 86400)::int as days
    from public.applications a
    join public.pipeline_stages s on s.id = a.stage_id and s.kind in ('open', 'offer') and s.sla_days is not null
    join public.vacancies v on v.id = a.vacancy_id and v.deleted_at is null
    join public.candidates c on c.id = a.candidate_id and c.deleted_at is null
    where a.deleted_at is null and a.closed_at is null
      and a.stage_changed_at < now() - make_interval(days => s.sla_days)
  ), ins as (
    insert into public.notifications (user_id, workspace_id, kind, title, body, link, dedupe_key)
    select st.recruiter, st.workspace_id, 'stuck',
           st.full_name || ' — ' || st.days || ' дн. на етапі «' || st.stage_name || '»',
           'Вакансія «' || st.title || '». Норма — ' || st.sla_days || ' дн. Зв’яжіться з кандидатом або перенесіть його на інший етап.',
           '/candidates/' || st.candidate_id,
           'stuck:' || st.id || ':' || st.stage_id
    from stuck st
    where st.recruiter is not null
    on conflict (user_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_count from ins;
  return v_count;
end $$;
revoke execute on function public.generate_stuck_reminders() from public, anon;
grant execute on function public.generate_stuck_reminders() to authenticated;

-- ---------------------------------------------------------------------
-- Передача кандидата колезі-рекрутеру
-- ---------------------------------------------------------------------
alter table public.applications add column referred_by uuid references public.profiles(id) on delete set null;
comment on column public.applications.referred_by is 'Колега-рекрутер, який передав кандидата у цю вакансію.';

insert into public.sources (name, sort_order)
select 'Колега-рекрутер', 90 where not exists (select 1 from public.sources where name = 'Колега-рекрутер');

create or replace function public.transfer_candidate(p_candidate uuid, p_to uuid, p_vacancy uuid, p_comment text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_cand public.candidates%rowtype;
  v_vac public.vacancies%rowtype;
  v_to_name text;
  v_me_name text;
  v_stage uuid;
  v_source uuid;
begin
  if v_me is null or not app.is_active_user() then
    raise exception 'Немає доступу' using errcode = 'insufficient_privilege';
  end if;
  if not app.can_read_candidate_id(p_candidate) then
    raise exception 'Кандидата не знайдено або немає доступу' using errcode = 'insufficient_privilege';
  end if;
  select * into v_cand from public.candidates where id = p_candidate and deleted_at is null;
  if v_cand.id is null then raise exception 'Кандидата не знайдено' using errcode = 'no_data_found'; end if;
  if p_to = v_me then raise exception 'Оберіть іншого рекрутера' using errcode = 'check_violation'; end if;
  select full_name into v_to_name from public.profiles where id = p_to and is_active;
  if v_to_name is null then raise exception 'Колегу не знайдено або його вимкнено' using errcode = 'no_data_found'; end if;
  if not exists (select 1 from public.workspace_members m where m.user_id = p_to and m.workspace_id = v_cand.workspace_id)
     and not exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
                     where ur.user_id = p_to and r.code in ('super_admin', 'admin')) then
    raise exception 'Колега не має доступу до цього простору' using errcode = 'check_violation';
  end if;
  select full_name into v_me_name from public.profiles where id = v_me;

  update public.candidates set owner_id = p_to where id = p_candidate;

  if p_vacancy is not null then
    select * into v_vac from public.vacancies where id = p_vacancy and deleted_at is null;
    if v_vac.id is null or v_vac.workspace_id <> v_cand.workspace_id then
      raise exception 'Вакансію не знайдено' using errcode = 'no_data_found';
    end if;
    if v_vac.status not in ('open', 'on_hold') then
      raise exception 'Вакансія закрита' using errcode = 'check_violation';
    end if;
    select id into v_stage from public.pipeline_stages
     where pipeline_id = v_vac.pipeline_id and is_active and kind = 'open' and archived_at is null
     order by sort_order limit 1;
    select id into v_source from public.sources where name = 'Колега-рекрутер';
    insert into public.applications (candidate_id, vacancy_id, stage_id, recruiter_id, referred_by, source_id, created_by)
    values (p_candidate, p_vacancy, v_stage, coalesce(v_vac.recruiter_id, p_to), v_me, v_source, v_me)
    on conflict (candidate_id, vacancy_id) do update set referred_by = excluded.referred_by;
  end if;

  insert into public.notes (candidate_id, author_id, body)
  values (p_candidate, v_me, 'Передано рекрутеру ' || v_to_name
          || coalesce(' у вакансію «' || v_vac.title || '»', '')
          || coalesce('. Коментар: ' || nullif(trim(p_comment), ''), ''));

  insert into public.notifications (user_id, workspace_id, kind, title, body, link, dedupe_key)
  values (p_to, v_cand.workspace_id, 'transfer',
          coalesce(v_me_name, 'Колега') || ' передав(ла) вам кандидата: ' || v_cand.full_name,
          coalesce('Вакансія «' || v_vac.title || '». ', '') || coalesce(nullif(trim(p_comment), ''), ''),
          '/candidates/' || p_candidate,
          'transfer:' || p_candidate || ':' || extract(epoch from now())::bigint)
  on conflict do nothing;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (v_me, 'transfer_candidate', 'candidates', p_candidate, jsonb_build_object('to', p_to, 'vacancy', p_vacancy));
  return v_to_name;
end $$;
revoke execute on function public.transfer_candidate(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.transfer_candidate(uuid, uuid, uuid, text) to authenticated;
