-- =====================================================================
-- «Мої задачі»: персональний планінг рекрутера.
-- Задачі бачить і змінює лише їхній власник (навіть адміністратори не бачать чужих).
-- Необов'язкові дата і час ставлять задачу в «Календар задач»;
-- remind_at — коли показати нагадування поверх усіх екранів CRM.
-- =====================================================================
create table public.recruiter_tasks (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body               text not null check (length(trim(body)) between 1 and 2000),
  due_date           date,                 -- день задачі (київський час)
  due_at             timestamptz,          -- точний час (якщо вказано)
  duration_min       int not null default 30 check (duration_min between 5 and 480),
  remind_before_min  int check (remind_before_min between 0 and 10080),
  remind_at          timestamptz,          -- коли нагадати (null — без нагадування)
  reminded_at        timestamptz,          -- нагадування показано і закрито
  done_at            timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (due_at is null or due_date is not null)
);
comment on table public.recruiter_tasks is 'Персональні робочі задачі рекрутера (видно лише власнику).';
create index ix_recruiter_tasks_owner on public.recruiter_tasks (owner_id, done_at, due_date);
create index ix_recruiter_tasks_remind on public.recruiter_tasks (owner_id, remind_at) where reminded_at is null and done_at is null;

create trigger trg_recruiter_tasks_updated before update on public.recruiter_tasks
  for each row execute function app.set_updated_at();

alter table public.recruiter_tasks enable row level security;
grant select, insert, update, delete on public.recruiter_tasks to authenticated;
grant all on public.recruiter_tasks to service_role;

create policy recruiter_tasks_own on public.recruiter_tasks for all to authenticated
  using (owner_id = auth.uid() and app.is_active_user())
  with check (owner_id = auth.uid() and app.is_active_user());

-- Пункт меню — для всіх користувачів, одразу після «Календаря»
insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select 'Мої задачі', 'list-todo', 9, 'system', 'tasks', null, false
where not exists (select 1 from public.menu_items where target_ref = 'tasks');
