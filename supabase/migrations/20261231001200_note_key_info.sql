-- Ключова інформація: будь-яку нотатку можна позначити зірочкою «Ключове».
-- Такі нотатки показуються першими у швидкому перегляді й окремим блоком
-- у «Резюме з нотатками».
alter table public.notes add column if not exists is_key boolean not null default false;

-- Редагувати нотатку може лише автор (RLS), а позначку «Ключове» ставить будь-хто,
-- хто бачить кандидата: тому окрема функція, яка змінює лише цей прапорець.
create or replace function public.set_note_key(p_note uuid, p_key boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_candidate uuid;
begin
  select n.candidate_id into v_candidate from public.notes n where n.id = p_note and n.deleted_at is null;
  if v_candidate is null or not app.can_read_candidate_id(v_candidate) then
    raise exception 'Нотатку не знайдено або немає доступу' using errcode = '42501';
  end if;
  update public.notes set is_key = coalesce(p_key, false) where id = p_note;
  return coalesce(p_key, false);
end $$;
revoke execute on function public.set_note_key(uuid, boolean) from public, anon;
grant execute on function public.set_note_key(uuid, boolean) to authenticated, service_role;
