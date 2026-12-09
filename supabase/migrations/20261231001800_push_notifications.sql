-- =====================================================================
-- Push-сповіщення на телефон і комп'ютер, коли CRM закрита.
-- Нагадування ті самі, що й у вікні поверх CRM: особисті задачі (remind_at)
-- і зустрічі/співбесіди/дзвінки (дзвінок — за 5 хв, решта — за 15 хв, «Нагадати пізніше»).
--
-- Як працює:
--   1. Користувач у профілі натискає «Дозволити сповіщення» → браузер дає підписку → push_subscriptions.
--   2. Щохвилини pg_cron викликає app.push_tick(): якщо комусь із підписаних настав час нагадування,
--      база через pg_net звертається до сайту CRM (POST /api/push/run з токеном).
--   3. Сайт забирає нагадування функцією push_claim_due (кожне — рівно один раз) і надсилає push.
-- Адресу сайту записує сам сайт (push_register_url), коли хтось вмикає сповіщення.
-- =====================================================================

-- Підписки браузерів/телефонів. Один користувач — кілька пристроїв.
create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint    text not null unique check (endpoint ~ '^https://'),
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
comment on table public.push_subscriptions is 'Підписки на push-сповіщення (пристрої користувача).';
create index ix_push_subscriptions_user on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon;
grant select, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

create policy push_subscriptions_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid() and app.is_active_user());

-- Що вже надіслано (щоб кожне нагадування прийшло один раз). Службова таблиця.
create table app.push_sent (
  user_id  uuid not null references public.profiles(id) on delete cascade,
  key      text not null,
  sent_at  timestamptz not null default now(),
  primary key (user_id, key)
);

-- Налаштування розсилки: адреса сайту і секретний токен для виклику з бази. Один рядок.
create table app.push_settings (
  id       boolean primary key default true check (id),
  app_url  text,
  token    text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into app.push_settings default values;
revoke all on app.push_sent, app.push_settings from public, anon, authenticated;

-- Підписати поточний пристрій (якщо пристроєм раніше користувався інший користувач — підписка переходить)
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null or not app.is_active_user() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'invalid subscription' using errcode = '22023';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now();
end $$;
revoke execute on function public.push_subscribe(text, text, text, text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;

-- Адреса сайту для щохвилинного виклику (лише сервер сайту з секретним ключем)
create or replace function public.push_register_url(p_url text)
returns void language sql volatile security definer set search_path = '' as $$
  update app.push_settings set app_url = rtrim(p_url, '/') where p_url ~ '^https?://' and app_url is distinct from rtrim(p_url, '/');
$$;
revoke execute on function public.push_register_url(text) from public, anon, authenticated;
grant execute on function public.push_register_url(text) to service_role;

-- Нагадування, час яких настав (не давніше 30 хв), для користувачів з підписками
create or replace function app.push_due()
returns table (
  user_id uuid, key text, source text, kind text, ref_id uuid, body text,
  due_date date, due_at timestamptz, starts_at timestamptz,
  candidate_id uuid, candidate_name text, phone text, vacancy_title text, meet_link text, location text
)
language sql stable security definer set search_path = '' as $$
  with subs as (
    select distinct s.user_id from public.push_subscriptions s
    join public.profiles p on p.id = s.user_id and p.is_active
  ),
  resp as (
    select i.id as interview_id, u.uid as user_id
    from public.interviews i
    join public.applications a on a.id = i.application_id
    cross join lateral (
      select i.organizer_id union select a.recruiter_id
      union select ip.user_id from public.interview_participants ip where ip.interview_id = i.id
    ) u(uid)
    where i.status in ('scheduled', 'rescheduled')
      and i.starts_at between now() - interval '1 hour' and now() + interval '1 hour'
      and u.uid in (select s.user_id from subs s)
  ),
  meetings as (
    select r.user_id, i.*, a.candidate_id, a.vacancy_id,
           coalesce(case when ack.starts_at = i.starts_at then ack.snooze_until end,
                    i.starts_at - make_interval(mins => case when i.kind = 'call' then 5 else 15 end)) as remind_at
    from resp r
    join public.interviews i on i.id = r.interview_id
    join public.applications a on a.id = i.application_id
    left join public.interview_reminders ack on ack.user_id = r.user_id and ack.interview_id = i.id
    where not (ack.starts_at is not distinct from i.starts_at and ack.dismissed_at is not null)
  )
  select t.owner_id, 't:' || t.id || ':' || floor(extract(epoch from t.remind_at))::bigint, 'task', null, t.id, t.body,
         t.due_date, t.due_at, null, null, null, null, null, null, null
  from public.recruiter_tasks t
  where t.owner_id in (select s.user_id from subs s)
    and t.done_at is null and t.reminded_at is null
    and t.remind_at <= now() and t.remind_at > now() - interval '30 minutes'
  union all
  select m.user_id, 'm:' || m.id || ':' || floor(extract(epoch from m.remind_at))::bigint, 'meeting', m.kind, m.id, null,
         null, null, m.starts_at, m.candidate_id, c.full_name, c.phone, v.title, m.meet_link, m.location
  from meetings m
  left join public.candidates c on c.id = m.candidate_id
  left join public.vacancies v on v.id = m.vacancy_id
  where m.remind_at <= now() and m.remind_at > now() - interval '30 minutes'
$$;
revoke execute on function app.push_due() from public, anon, authenticated;

-- Забрати нагадування для розсилки: кожне повертається лише один раз (навіть при одночасних викликах)
create or replace function public.push_claim_due(p_token text)
returns table (
  user_id uuid, key text, source text, kind text, ref_id uuid, body text,
  due_date date, due_at timestamptz, starts_at timestamptz,
  candidate_id uuid, candidate_name text, phone text, vacancy_title text, meet_link text, location text
)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_token is null or p_token is distinct from (select s.token from app.push_settings s) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from app.push_sent ps where ps.sent_at < now() - interval '3 days';
  return query
    with d as (select * from app.push_due()),
    ins as (
      insert into app.push_sent (user_id, key)
      select d.user_id, d.key from d
      on conflict do nothing
      returning push_sent.user_id, push_sent.key
    )
    select d.* from d join ins on ins.user_id = d.user_id and ins.key = d.key;
end $$;
revoke execute on function public.push_claim_due(text) from public, anon, authenticated;
grant execute on function public.push_claim_due(text) to service_role;

-- Щохвилинна перевірка (pg_cron): звертаємось до сайту, лише коли є що надіслати
create or replace function app.push_tick()
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_url text;
  v_token text;
begin
  select s.app_url, s.token into v_url, v_token from app.push_settings s;
  if v_url is null or not exists (select 1 from app.push_due()) then
    return;
  end if;
  perform net.http_post(
    url := v_url || '/api/push/run',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_token),
    timeout_milliseconds := 30000
  );
end $$;
revoke execute on function app.push_tick() from public, anon, authenticated;

-- Розклад. У Supabase pg_cron і pg_net доступні; у локальному тесті їх немає — тоді пропускаємо.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    execute 'create extension if not exists pg_net with schema extensions';
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    execute $c$select cron.schedule('push-reminders', '* * * * *', 'select app.push_tick()')$c$;
  else
    raise notice 'pg_cron/pg_net недоступні: розклад push-нагадувань не створено';
  end if;
end $$;
