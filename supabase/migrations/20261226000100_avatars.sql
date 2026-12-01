-- Фото користувачів CRM (кружечок у картці користувача і всюди, де видно користувача та його роль).
-- Файли — у приватному сховищі, видає їх лише сервер після входу в CRM.
alter table public.profiles add column avatar_path text check (avatar_path is null or avatar_path ~ '^[0-9a-f-]{36}/[0-9a-z]+\.(jpg|png|webp)$');
alter table public.profiles add column avatar_updated_at timestamptz;
grant update (avatar_path, avatar_updated_at) on public.profiles to authenticated;

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('avatars', 'avatars', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  else
    raise notice 'Схема storage відсутня (локальний тест) — bucket не створено';
  end if;
end $$;
