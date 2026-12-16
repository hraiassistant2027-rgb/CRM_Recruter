-- «Розвиток і комунікації» → «Проєкти участі»: участь команди в заході (день кар'єри, ярмарок, навчання),
-- матеріали, розроблені для нього, учасники, зв'язок із вузом і кількість студентів, внесених у базу «Студенти»

create table public.growth_projects (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 300),
  university_id uuid references public.universities(id) on delete set null,
  event_id uuid references public.learning_events(id) on delete set null,
  starts_on date,
  ends_on date,
  participant_ids uuid[] not null default '{}',
  participants_note text check (participants_note is null or char_length(participants_note) <= 500),
  -- Позначка «Звідки» в базі «Студенти» (напр. «КНУБА, березень 2025») — за нею рахуються студенти-контакти
  student_event text check (student_event is null or char_length(student_event) <= 200),
  summary text check (summary is null or char_length(summary) <= 3000),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint growth_projects_dates check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index growth_projects_uni_idx on public.growth_projects(university_id, starts_on desc);
create index growth_projects_event_idx on public.growth_projects(event_id);

alter table public.growth_projects enable row level security;
grant select, insert, update, delete on public.growth_projects to authenticated;
grant all on public.growth_projects to service_role;
create policy growth_projects_select on public.growth_projects for select to authenticated using (app.is_active_user());
create policy growth_projects_insert on public.growth_projects for insert to authenticated
  with check (app.is_active_user() and created_by = auth.uid());
-- Доповнювати проєкт може вся команда (як картку вузу)
create policy growth_projects_update on public.growth_projects for update to authenticated
  using (app.is_active_user()) with check (app.is_active_user());
create policy growth_projects_delete on public.growth_projects for delete to authenticated
  using ((created_by = auth.uid() and app.is_active_user()) or app.is_super_admin());

-- Матеріали тепер можуть належати заходу або проєкту
alter table public.learning_materials
  alter column event_id drop not null,
  add column project_id uuid references public.growth_projects(id) on delete cascade,
  add constraint learning_materials_owner check ((event_id is not null) <> (project_id is not null));
create index learning_materials_project_idx on public.learning_materials(project_id, created_at);

-- Пункт меню в групі «Розвиток і комунікації»
insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select 'Проєкти участі', 'folder-kanban', 16, 'system', 'growth_projects', null, false
where not exists (select 1 from public.menu_items m where m.target_ref = 'growth_projects');
