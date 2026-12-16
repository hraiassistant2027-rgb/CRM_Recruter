-- =====================================================================
-- «Доробки»: будь-хто з команди з будь-якої сторінки виділяє область екрана,
-- пише коментар (помилка або пропозиція) і надсилає. Список бачить лише суперадмін,
-- він же ставить статус: нова → термінова / не термінова → виконано.
-- Скріни — у приватному сховищі 'feedback' (віддаються лише через сервер після перевірки RLS).
-- =====================================================================

create table public.feedback_items (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null default 'bug' check (kind in ('bug', 'idea')),
  status          text not null default 'new' check (status in ('new', 'urgent', 'normal', 'done')),
  comment         text not null check (char_length(trim(comment)) between 1 and 4000),
  page_path       text check (page_path is null or (page_path ~ '^/' and char_length(page_path) <= 500)),
  page_title      text check (page_title is null or char_length(page_title) <= 300),
  screenshot_path text check (screenshot_path is null or char_length(screenshot_path) <= 300),
  admin_note      text check (admin_note is null or char_length(admin_note) <= 4000),
  created_by      uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  done_at         timestamptz
);
comment on table public.feedback_items is 'Доробки: помилки і пропозиції від команди зі скріном сторінки. Бачить і веде суперадмін.';
create index ix_feedback_items_status on public.feedback_items (status, created_at desc);
create trigger trg_feedback_items_updated before update on public.feedback_items
  for each row execute function app.set_updated_at();

-- Дата виконання ставиться сама; автора, сторінку і скрін змінити не можна
create or replace function app.feedback_items_guard()
returns trigger language plpgsql set search_path = public, app as $$
begin
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.page_path := old.page_path;
  new.screenshot_path := old.screenshot_path;
  if new.status = 'done' and old.status <> 'done' then new.done_at := now();
  elsif new.status <> 'done' then new.done_at := null;
  end if;
  return new;
end $$;
create trigger trg_feedback_items_guard before update on public.feedback_items
  for each row execute function app.feedback_items_guard();

alter table public.feedback_items enable row level security;
revoke all on public.feedback_items from anon;
grant select, insert, update, delete on public.feedback_items to authenticated;
grant all on public.feedback_items to service_role;

-- Надіслати може кожен активний користувач (лише від себе і лише як нову)
create policy feedback_items_insert on public.feedback_items for insert to authenticated
  with check (app.is_active_user() and created_by = auth.uid() and status = 'new' and admin_note is null);
-- Бачить суперадмін (усі) і автор (свої)
create policy feedback_items_select on public.feedback_items for select to authenticated
  using (app.is_super_admin() or (created_by = auth.uid() and app.is_active_user()));
create policy feedback_items_update on public.feedback_items for update to authenticated
  using (app.is_super_admin()) with check (app.is_super_admin());
create policy feedback_items_delete on public.feedback_items for delete to authenticated
  using (app.is_super_admin());

-- Сповіщення (дзвіночок) усім суперадмінам про нову доробку
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('stuck', 'transfer', 'adaptation', 'info', 'feedback'));

create or replace function app.feedback_items_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_author text;
begin
  select coalesce(nullif(p.full_name, ''), p.email) into v_author from public.profiles p where p.id = new.created_by;
  insert into public.notifications (user_id, kind, title, body, link, dedupe_key)
  select distinct ur.user_id, 'feedback',
         case when new.kind = 'idea' then 'Нова пропозиція' else 'Нова помилка' end || ' від ' || coalesce(v_author, 'колеги'),
         left(new.comment, 200),
         '/feedback?open=' || new.id,
         'feedback:' || new.id
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id and r.code = 'super_admin'
  join public.profiles p on p.id = ur.user_id and p.is_active
  on conflict (user_id, dedupe_key) do nothing;
  return new;
end $$;
revoke execute on function app.feedback_items_notify() from public, anon, authenticated;
create trigger trg_feedback_items_notify after insert on public.feedback_items
  for each row execute function app.feedback_items_notify();

-- Приватне сховище скрінів
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('feedback', 'feedback', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  else
    raise notice 'Схема storage відсутня (локальний тест) — bucket не створено';
  end if;
end $$;

-- Право на розділ — лише у суперадміна
insert into public.permissions (code, module, name) values
  ('feedback.manage', 'system', 'Доробки: помилки і пропозиції від команди')
on conflict (code) do nothing;
alter table public.role_permissions disable trigger trg_role_permissions_guard;
insert into public.role_permissions (role_id, permission_code, scope)
select r.id, 'feedback.manage', 'all' from public.roles r where r.code = 'super_admin'
on conflict do nothing;
alter table public.role_permissions enable trigger trg_role_permissions_guard;

-- Пункт меню (у коді — плитка групи «Налаштування», web/lib/menu-groups.ts)
insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select 'Доробки', 'message-square-warning', 17, 'system', 'feedback', 'feedback.manage', false
where not exists (select 1 from public.menu_items where target_ref = 'feedback');
