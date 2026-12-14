-- =====================================================================
-- «Розвиток і комунікації»: заходи для розвитку HR і рекрутингу
-- (конференції, вебінари, курси, тренінги — українські й міжнародні).
--
-- Як працює:
--   1. Двічі на тиждень (пн і чт, 08:00 за Києвом) pg_cron викликає app.learning_tick():
--      база через pg_net звертається до сайту CRM (POST /api/learning/scan з тим самим
--      секретним токеном, що й push-нагадування).
--   2. Сайт шукає нові заходи в інтернеті (Claude + веб-пошук) і додає їх у learning_events.
--      Якщо знайшлися нові — кожному активному користувачу приходить сповіщення (дзвіночок).
--   3. Користувач відмічає захід галочкою → у його «Мої задачі» з датою заходу додається задача,
--      тож захід з'являється в «Календарі задач» і нагадується напередодні. Зняв галочку — задача зникає.
-- Заходи спільні для всієї команди; відмітки й приховані заходи — особисті.
-- =====================================================================

create table public.learning_events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(trim(title)) between 1 and 300),
  provider    text check (provider is null or length(provider) <= 200),
  starts_on   date,
  ends_on     date,
  dates_text  text check (dates_text is null or length(dates_text) <= 200),
  format      text not null default 'online' check (format in ('online', 'offline', 'hybrid')),
  city        text check (city is null or length(city) <= 100),
  price       text check (price is null or length(price) <= 100),
  is_free     boolean,
  url         text not null check (url ~ '^https?://[^\s]+$' and length(url) <= 1000),
  -- Посилання без http(s), www і кінцевих «/» — щоб той самий захід не додавався двічі
  url_key     text generated always as (
                lower(regexp_replace(regexp_replace(url, '^https?://(www\.)?', ''), '[/?#]+$', ''))
              ) stored,
  region      text not null default 'ua' check (region in ('ua', 'intl')),
  topic       text check (topic is null or length(topic) <= 100),
  summary     text check (summary is null or length(summary) <= 1000),
  origin      text not null default 'manual' check (origin in ('auto', 'manual')),
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  found_at    timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  unique (url_key)
);
comment on table public.learning_events is 'Заходи для розвитку HR і рекрутингу: знайдені автопошуком (auto) або додані вручну (manual).';
create index ix_learning_events_dates on public.learning_events (starts_on, found_at desc);
create trigger trg_learning_events_updated before update on public.learning_events
  for each row execute function app.set_updated_at();

alter table public.learning_events enable row level security;
revoke all on public.learning_events from anon;
grant select, insert, update, delete on public.learning_events to authenticated;
grant all on public.learning_events to service_role;

create policy learning_events_select on public.learning_events for select to authenticated
  using (app.is_active_user());
-- Вручну додає будь-хто з активних користувачів; автопошук пише лише сервер (service_role)
create policy learning_events_insert on public.learning_events for insert to authenticated
  with check (app.is_active_user() and origin = 'manual' and created_by = auth.uid());
-- Змінити чи видалити можна свій доданий вручну захід; суперадмін — будь-який
create policy learning_events_update on public.learning_events for update to authenticated
  using ((created_by = auth.uid() and origin = 'manual' and app.is_active_user()) or app.is_super_admin())
  with check ((created_by = auth.uid() and origin = 'manual' and app.is_active_user()) or app.is_super_admin());
create policy learning_events_delete on public.learning_events for delete to authenticated
  using ((created_by = auth.uid() and origin = 'manual' and app.is_active_user()) or app.is_super_admin());

-- Особисті відмітки: picked — «іду», захід у календарі (task_id); hidden — «не цікаво»
create table public.learning_marks (
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  event_id    uuid not null references public.learning_events(id) on delete cascade,
  status      text not null check (status in ('picked', 'hidden')),
  task_id     uuid references public.recruiter_tasks(id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (user_id, event_id)
);
comment on table public.learning_marks is 'Відмітки заходів користувачем (видно лише власнику): picked — у календарі, hidden — приховано.';
create index ix_learning_marks_event on public.learning_marks (event_id);

alter table public.learning_marks enable row level security;
revoke all on public.learning_marks from anon;
grant select, insert, update, delete on public.learning_marks to authenticated;
grant all on public.learning_marks to service_role;
create policy learning_marks_own on public.learning_marks for all to authenticated
  using (user_id = auth.uid() and app.is_active_user())
  with check (user_id = auth.uid() and app.is_active_user());

-- Стан автопошуку. Службова таблиця, один рядок.
create table app.learning_scan (
  id           boolean primary key default true check (id),
  started_at   timestamptz,
  finished_at  timestamptz,
  found        int,
  error        text
);
insert into app.learning_scan default values;
revoke all on app.learning_scan from public, anon, authenticated;

-- Коли був останній пошук (показується на сторінці розділу)
create or replace function public.learning_scan_status()
returns table (started_at timestamptz, finished_at timestamptz, found int, error text, running boolean)
language sql stable security definer set search_path = '' as $$
  select s.started_at, s.finished_at, s.found, s.error,
         s.started_at is not null and s.started_at > coalesce(s.finished_at, '-infinity') and s.started_at > now() - interval '20 minutes'
  from app.learning_scan s
  where app.is_active_user()
$$;
revoke execute on function public.learning_scan_status() from public, anon;
grant execute on function public.learning_scan_status() to authenticated;

-- Почати пошук (лише сервер сайту). p_token — токен виклику з бази (null — запуск кнопкою «Шукати зараз»,
-- користувача вже перевірив сайт). Повертає false, якщо пошук іде зараз або був менше ніж p_min_minutes тому.
create or replace function public.learning_scan_begin(p_token text, p_min_minutes int)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  v_ok boolean;
begin
  if p_token is not null and p_token is distinct from (select s.token from app.push_settings s) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update app.learning_scan s
     set started_at = now(), error = null
   where (s.started_at is null or s.started_at <= now() - make_interval(mins => greatest(p_min_minutes, 0)))
     and (s.started_at is null or s.started_at <= coalesce(s.finished_at, '-infinity') or s.started_at < now() - interval '20 minutes')
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;
revoke execute on function public.learning_scan_begin(text, int) from public, anon, authenticated;
grant execute on function public.learning_scan_begin(text, int) to service_role;

create or replace function public.learning_scan_finish(p_found int, p_error text)
returns void language sql volatile security definer set search_path = '' as $$
  update app.learning_scan set finished_at = now(), found = p_found, error = left(p_error, 500);
$$;
revoke execute on function public.learning_scan_finish(int, text) from public, anon, authenticated;
grant execute on function public.learning_scan_finish(int, text) to service_role;

-- Сповістити всіх активних користувачів про нові заходи (одне сповіщення на день)
create or replace function public.learning_notify(p_count int)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare
  v_count int;
begin
  if coalesce(p_count, 0) <= 0 then return 0; end if;
  insert into public.notifications (user_id, kind, title, body, link, dedupe_key)
  select p.id, 'info', 'З''явились нові програми навчання',
         'Розвиток і комунікації: знайдено нових заходів — ' || p_count || '. Відмітьте ті, що цікаві, — вони стануть у ваш календар.',
         '/learning', 'learning:' || ((now() at time zone 'Europe/Kyiv')::date)
  from public.profiles p
  where p.is_active
  on conflict (user_id, dedupe_key) do update
    set body = excluded.body, read_at = null, created_at = now();
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke execute on function public.learning_notify(int) from public, anon, authenticated;
grant execute on function public.learning_notify(int) to service_role;

-- Двічі на тиждень: звертаємось до сайту, якщо адреса відома і пошук не йшов останні 2 доби
create or replace function app.learning_tick()
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_url text;
  v_token text;
begin
  select s.app_url, s.token into v_url, v_token from app.push_settings s;
  if v_url is null or exists (select 1 from app.learning_scan l where l.started_at > now() - interval '2 days') then
    return;
  end if;
  perform net.http_post(
    url := v_url || '/api/learning/scan',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_token),
    timeout_milliseconds := 30000
  );
end $$;
revoke execute on function app.learning_tick() from public, anon, authenticated;

-- Розклад: пн і чт о 06:00 UTC (08:00 взимку / 09:00 влітку за Києвом). Локально pg_cron немає — пропускаємо.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    execute 'create extension if not exists pg_net with schema extensions';
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    execute $c$select cron.schedule('learning-scan', '0 6 * * 1,4', 'select app.learning_tick()')$c$;
  else
    raise notice 'pg_cron/pg_net недоступні: розклад автопошуку заходів не створено';
  end if;
end $$;

-- Пункт меню — для всіх користувачів, перед «Налаштуваннями»
insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select 'Розвиток і комунікації', 'sprout', 16, 'system', 'learning', null, false
where not exists (select 1 from public.menu_items where target_ref = 'learning');
update public.menu_items m set sort_order = x.ord
from (values ('templates', 17), ('settings', 18), ('builder', 19)) as x(ref, ord)
where m.target_type = 'system' and m.target_ref = x.ref;
