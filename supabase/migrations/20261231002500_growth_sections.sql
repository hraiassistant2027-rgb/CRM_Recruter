-- =====================================================================
-- «Розвиток і комунікації» стає групою з трьох підрозділів:
--   1. Навчання HR/Рекрутмент          — learning_events.kind = 'training' (як раніше)
--   2. Кар'єрні заходи / Ярмарки вакансій — learning_events.kind = 'career': дні кар'єри у вузах,
--      ярмарки вакансій (як на ВДНХ), зустрічі зі студентами і випускниками. Шукаються автоматично.
--   3. Вузи на контакті                — картки навчальних закладів: фото, опис, контактні особи
--      і графік корисних заходів (кар'єрні заходи з university_id).
-- =====================================================================

create table public.universities (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(trim(name)) between 2 and 300),
  short_name   text check (short_name is null or length(short_name) <= 50),
  city         text check (city is null or length(city) <= 100),
  website      text check (website is null or (website ~ '^https?://[^\s]+$' and length(website) <= 500)),
  description  text check (description is null or length(description) <= 4000),
  photo_path   text,
  photo_updated_at timestamptz,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
comment on table public.universities is 'Вузи на контакті: навчальні заклади, з якими працює команда (фото, опис, контакти, заходи).';
create trigger trg_universities_updated before update on public.universities
  for each row execute function app.set_updated_at();

create table public.university_contacts (
  id             uuid primary key default gen_random_uuid(),
  university_id  uuid not null references public.universities(id) on delete cascade,
  full_name      text not null check (length(trim(full_name)) between 2 and 200),
  position       text check (position is null or length(position) <= 200),
  phone          text check (phone is null or length(phone) <= 50),
  email          text check (email is null or length(email) <= 200),
  note           text check (note is null or length(note) <= 1000),
  created_at     timestamptz not null default now()
);
comment on table public.university_contacts is 'Контактні особи у вузі (центр кар''єри, деканат, викладачі).';
create index ix_university_contacts_uni on public.university_contacts (university_id);

-- Заходи: вид (навчання / кар'єрний) і вуз, де він проходить. Посилання для заходів вузу необов'язкове.
alter table public.learning_events
  add column kind text not null default 'training' check (kind in ('training', 'career')),
  add column university_id uuid references public.universities(id) on delete set null,
  alter column url drop not null;
create index ix_learning_events_kind on public.learning_events (kind, starts_on);
create index ix_learning_events_university on public.learning_events (university_id) where university_id is not null;

-- Доступ: бачать і ведуть усі активні користувачі; видаляє автор або суперадмін
alter table public.universities enable row level security;
alter table public.university_contacts enable row level security;
revoke all on public.universities, public.university_contacts from anon;
grant select, insert, update, delete on public.universities, public.university_contacts to authenticated;
grant all on public.universities, public.university_contacts to service_role;

create policy universities_select on public.universities for select to authenticated using (app.is_active_user());
create policy universities_insert on public.universities for insert to authenticated
  with check (app.is_active_user() and created_by = auth.uid());
create policy universities_update on public.universities for update to authenticated
  using (app.is_active_user()) with check (app.is_active_user());
create policy universities_delete on public.universities for delete to authenticated
  using ((created_by = auth.uid() and app.is_active_user()) or app.is_super_admin());

create policy university_contacts_all on public.university_contacts for all to authenticated
  using (app.is_active_user()) with check (app.is_active_user());

-- Захід, прив'язаний до вузу (графік вузу), може змінювати будь-хто з команди — як і саму картку вузу
drop policy learning_events_update on public.learning_events;
create policy learning_events_update on public.learning_events for update to authenticated
  using ((created_by = auth.uid() and origin = 'manual' and app.is_active_user())
         or (university_id is not null and origin = 'manual' and app.is_active_user())
         or app.is_super_admin())
  with check ((created_by = auth.uid() and origin = 'manual' and app.is_active_user())
              or (university_id is not null and origin = 'manual' and app.is_active_user())
              or app.is_super_admin());

-- Сповіщення про нові заходи — окремо для навчання і для кар'єрних заходів
drop function public.learning_notify(int);
create or replace function public.learning_notify(p_count int, p_kind text default 'training')
returns int language plpgsql volatile security definer set search_path = '' as $$
declare
  v_count int;
  v_career boolean := p_kind = 'career';
begin
  if coalesce(p_count, 0) <= 0 then return 0; end if;
  insert into public.notifications (user_id, kind, title, body, link, dedupe_key)
  select p.id, 'info',
         case when v_career then 'З''явились нові кар''єрні заходи і ярмарки вакансій' else 'З''явились нові програми навчання' end,
         case when v_career
              then 'Кар''єрні заходи / Ярмарки вакансій: знайдено нових — ' || p_count || '. Відмітьте ті, куди варто піти, — вони стануть у ваш календар.'
              else 'Навчання HR/Рекрутмент: знайдено нових заходів — ' || p_count || '. Відмітьте ті, що цікаві, — вони стануть у ваш календар.' end,
         case when v_career then '/career-events' else '/learning' end,
         (case when v_career then 'career:' else 'learning:' end) || ((now() at time zone 'Europe/Kyiv')::date)
  from public.profiles p
  where p.is_active
  on conflict (user_id, dedupe_key) do update
    set body = excluded.body, read_at = null, created_at = now();
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke execute on function public.learning_notify(int, text) from public, anon, authenticated;
grant execute on function public.learning_notify(int, text) to service_role;

-- Меню: три підрозділи групи «Розвиток і комунікації» (група — у коді, web/lib/menu-groups.ts)
update public.menu_items set name = 'Навчання HR/Рекрутмент', icon = 'book-open'
where target_type = 'system' and target_ref = 'learning' and name = 'Розвиток і комунікації';
insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select v.name, v.icon, v.ord, 'system', v.ref, null, false
from (values ('Кар''єрні заходи / Ярмарки вакансій', 'megaphone', 16, 'career_events'),
             ('Вузи на контакті', 'school', 16, 'universities')) as v(name, icon, ord, ref)
where not exists (select 1 from public.menu_items m where m.target_ref = v.ref);
