-- =====================================================================
-- База студентів (КНУБА, Європейський університет та інші) — майбутні практиканти, стажери, працівники
-- =====================================================================
create table public.students (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null default app.current_workspace() references public.workspaces(id),
  full_name        text not null check (length(trim(full_name)) between 2 and 200),
  university       text not null default 'knuba' check (university in ('knuba', 'eu', 'other')),
  university_other text check (university_other is null or length(university_other) <= 200),
  faculty          text check (faculty is null or length(faculty) <= 200),
  specialty        text check (specialty is null or length(specialty) <= 200),
  course           int check (course between 1 and 7),
  graduation_year  int check (graduation_year between 2000 and 2100),
  phone            text check (phone is null or length(phone) <= 32),
  email            text check (email is null or length(email) <= 200),
  interest         text not null default 'job' check (interest in ('practice', 'internship', 'job', 'other')),
  status           text not null default 'new' check (status in ('new', 'contacted', 'interested', 'candidate', 'not_interested')),
  notes            text check (notes is null or length(notes) <= 5000),
  candidate_id     uuid references public.candidates(id) on delete set null,
  created_by       uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);
comment on table public.students is 'Студенти партнерських університетів (КНУБА, Європейський університет).';
create index ix_students_ws on public.students (workspace_id, university, graduation_year) where deleted_at is null;

create trigger trg_students_updated before update on public.students for each row execute function app.set_updated_at();

alter table public.students enable row level security;
grant select, insert, update on public.students to authenticated;
grant all on public.students to service_role;
create policy students_select on public.students for select to authenticated using (app.has_permission('candidates.read'));
create policy students_insert on public.students for insert to authenticated with check (app.has_permission('candidates.create'));
create policy students_update on public.students for update to authenticated using (app.has_permission('candidates.update'));
create policy students_workspace on public.students as restrictive for all to authenticated
  using (workspace_id = any ((select app.visible_workspaces())::uuid[]))
  with check (app.member_of(workspace_id));

insert into public.sources (name, sort_order)
select 'Університети (студенти)', 80 where not exists (select 1 from public.sources where name = 'Університети (студенти)');

insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select 'Студенти', 'graduation-cap', 6, 'system', 'students', 'candidates.read', false
where not exists (select 1 from public.menu_items where target_ref = 'students');
