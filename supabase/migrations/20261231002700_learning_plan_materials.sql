-- «Навчання»: редагування заходів командою, матеріали до курсів (файли і посилання), план відвідувань на пів року

-- 1. Виправити дані заходу (у т.ч. знайденого автопошуком) може будь-хто з активної команди
drop policy learning_events_update on public.learning_events;
create policy learning_events_update on public.learning_events for update to authenticated
  using (app.is_active_user()) with check (app.is_active_user());

-- Походження і автора заходу при редагуванні не змінити (крім сервера)
create or replace function app.learning_events_keep_origin()
returns trigger language plpgsql set search_path = public, app as $$
begin
  if current_user = 'authenticated' then
    new.origin := old.origin;
    new.created_by := old.created_by;
    new.found_at := old.found_at;
  end if;
  return new;
end $$;
create trigger learning_events_keep_origin before update on public.learning_events
  for each row execute function app.learning_events_keep_origin();

-- 2. Матеріали до заходу / курсу: посилання або файл (файл — у приватному сховищі 'learning')
create table public.learning_materials (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.learning_events(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  url text check (url is null or (url ~ '^https?://' and char_length(url) <= 1000)),
  file_path text check (file_path is null or char_length(file_path) <= 500),
  file_name text check (file_name is null or char_length(file_name) <= 300),
  file_size int check (file_size is null or file_size between 0 and 26214400),
  mime_type text check (mime_type is null or char_length(mime_type) <= 200),
  note text check (note is null or char_length(note) <= 1000),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint learning_materials_link_or_file check (url is not null or file_path is not null)
);
create index learning_materials_event_idx on public.learning_materials(event_id, created_at);

alter table public.learning_materials enable row level security;
grant select, insert, update, delete on public.learning_materials to authenticated;
grant all on public.learning_materials to service_role;
create policy learning_materials_select on public.learning_materials for select to authenticated
  using (app.is_active_user());
create policy learning_materials_insert on public.learning_materials for insert to authenticated
  with check (app.is_active_user() and created_by = auth.uid());
create policy learning_materials_update on public.learning_materials for update to authenticated
  using (app.is_active_user()) with check (app.is_active_user());
-- Видалити: хто додав, або суперадмін
create policy learning_materials_delete on public.learning_materials for delete to authenticated
  using ((created_by = auth.uid() and app.is_active_user()) or app.is_super_admin());

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('learning', 'learning', false, 20971520, array[
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain', 'text/csv',
      'image/jpeg', 'image/png', 'image/webp',
      'application/zip'
    ])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  else
    raise notice 'Схема storage відсутня (локальний тест) — bucket не створено';
  end if;
end $$;

-- 3. План команди: хто з активних користувачів відмітив який захід (відмітки особисті, тому через функцію)
create or replace function public.learning_plan()
returns table (event_id uuid, user_id uuid, full_name text)
language sql stable security definer set search_path = public, app
as $$
  select m.event_id, m.user_id, coalesce(nullif(p.full_name, ''), p.email)::text
  from public.learning_marks m
  join public.profiles p on p.id = m.user_id
  where m.status = 'picked' and app.is_active_user()
$$;
revoke all on function public.learning_plan() from public;
grant execute on function public.learning_plan() to authenticated;
