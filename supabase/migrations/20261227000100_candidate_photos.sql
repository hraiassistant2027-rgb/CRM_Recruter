-- Фото кандидата: береться з резюме автоматично (або завантажується вручну).
-- Окрема таблиця, щоб пошук фото не змінював дату оновлення картки кандидата.
create table public.candidate_photos (
  candidate_id  uuid primary key references public.candidates(id) on delete cascade,
  path          text check (path is null or path ~ '^candidates/[0-9a-f-]{36}/[0-9a-z]+\.(jpg|png|webp)$'),
  source        text check (source in ('resume', 'manual')),
  updated_at    timestamptz,
  checked_at    timestamptz not null default now()
);
comment on table public.candidate_photos is 'Фото кандидатів (path null — у резюме фото не знайдено).';
alter table public.candidate_photos enable row level security;
grant select on public.candidate_photos to authenticated;
grant all on public.candidate_photos to service_role;
create policy candidate_photos_select on public.candidate_photos for select to authenticated
  using (app.can_read_candidate_id(candidate_id));

-- Нове резюме — шукаємо фото знову, якщо його ще немає
create or replace function app.recheck_candidate_photo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.candidate_photos where candidate_id = new.candidate_id and path is null and source is null;
  return new;
end $$;
create trigger trg_documents_photo after insert on public.documents
  for each row execute function app.recheck_candidate_photo();

-- Кандидати з резюме, для яких фото ще не шукали (для фонового пошуку; лише сервер)
create or replace function public.candidates_without_photo_check(p_limit int)
returns table (id uuid) language sql stable security definer set search_path = '' as $$
  select c.id from public.candidates c
  where c.deleted_at is null
    and not exists (select 1 from public.candidate_photos p where p.candidate_id = c.id)
    and exists (select 1 from public.documents d where d.candidate_id = c.id and d.deleted_at is null
                and lower(d.original_name) ~ '\.(docx|pdf)$')
  order by c.updated_at desc
  limit least(greatest(p_limit, 1), 20)
$$;
revoke execute on function public.candidates_without_photo_check(int) from public, anon, authenticated;
grant execute on function public.candidates_without_photo_check(int) to service_role;
