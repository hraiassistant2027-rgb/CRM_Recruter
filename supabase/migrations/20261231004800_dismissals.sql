-- =====================================================================
-- Звільнені кандидати: у картці кандидата на вакансії, де він «Працевлаштований»,
-- рекрутер позначає «Звільнено» — дата, причини (можна кілька), «Інша» зі своїм
-- текстом і коментар. Статистика — на дашборді («Ключові показники HR»),
-- на «Моєму столі» рекрутера і в списку кандидатів (статус «Звільнені»).
-- =====================================================================

alter table public.applications
  add column if not exists dismissed_on date,
  add column if not exists dismissal_reasons text[] not null default '{}',
  add column if not exists dismissal_other text check (dismissal_other is null or length(dismissal_other) between 1 and 300),
  add column if not exists dismissal_note text check (dismissal_note is null or length(dismissal_note) between 1 and 1000),
  add column if not exists dismissed_at timestamptz,
  add column if not exists dismissed_by uuid references public.profiles(id) on delete set null;

alter table public.applications
  add constraint applications_dismissal_reasons_chk check (
    dismissal_reasons <@ array['salary', 'manager', 'workload', 'company', 'no_reservation', 'conflict',
                               'relocation', 'other_job', 'family', 'fired', 'other']::text[]);

comment on column public.applications.dismissed_on is 'Дата звільнення працівника, найнятого через цю вакансію (null — працює).';
comment on column public.applications.dismissal_reasons is 'Причини звільнення (коди, див. web/lib/dismissals.ts).';
comment on column public.applications.dismissal_other is 'Текст «Інша причина».';
comment on column public.applications.dismissal_note is 'Коментар рекрутера до звільнення.';

create index if not exists ix_applications_dismissed on public.applications (dismissed_on)
  where dismissed_on is not null and deleted_at is null;

-- Перевірка і службові поля звільнення
create or replace function app.applications_dismissal()
returns trigger language plpgsql set search_path = '' as $$
declare v_hired date;
begin
  if new.dismissed_on is not null and new.hired_at is null and old.hired_at is null then
    raise exception 'Позначити звільненим можна лише працевлаштованого кандидата' using errcode = 'check_violation';
  end if;
  -- Звільнення зняли або кандидата повернули з «Працевлаштований» — поля звільнення очищаються
  if new.hired_at is null or new.dismissed_on is null then
    new.dismissed_on := null;
    new.dismissal_reasons := '{}';
    new.dismissal_other := null;
    new.dismissal_note := null;
    new.dismissed_at := null;
    new.dismissed_by := null;
    return new;
  end if;
  if new.dismissed_on is not distinct from old.dismissed_on
     and new.dismissal_reasons is not distinct from old.dismissal_reasons
     and new.dismissal_other is not distinct from old.dismissal_other
     and new.dismissal_note is not distinct from old.dismissal_note then
    return new;
  end if;

  new.dismissal_reasons := array(select distinct r from unnest(new.dismissal_reasons) r order by r);
  if cardinality(new.dismissal_reasons) = 0 then
    raise exception 'Вкажіть причину звільнення' using errcode = 'check_violation';
  end if;
  new.dismissal_other := nullif(trim(new.dismissal_other), '');
  new.dismissal_note := nullif(trim(new.dismissal_note), '');
  if 'other' = any (new.dismissal_reasons) then
    if new.dismissal_other is null then
      raise exception 'Опишіть іншу причину звільнення' using errcode = 'check_violation';
    end if;
  else
    new.dismissal_other := null;
  end if;
  v_hired := (new.hired_at at time zone 'Europe/Kyiv')::date;
  if new.dismissed_on < v_hired then
    raise exception 'Дата звільнення раніше за дату виходу на роботу (%)', to_char(v_hired, 'DD.MM.YYYY')
      using errcode = 'check_violation';
  end if;
  if new.dismissed_on > (now() at time zone 'Europe/Kyiv')::date + 92 then
    raise exception 'Дата звільнення занадто далеко в майбутньому' using errcode = 'check_violation';
  end if;
  new.dismissed_at := now();
  new.dismissed_by := auth.uid();
  return new;
end $$;

create trigger trg_applications_dismissal
  before update of dismissed_on, dismissal_reasons, dismissal_other, dismissal_note, hired_at on public.applications
  for each row execute function app.applications_dismissal();

-- Звільнили — ще не надіслані анкети адаптації скасовуються; звільнення зняли — повертаються
create or replace function app.applications_dismissal_adaptation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.dismissed_on is not null and old.dismissed_on is null then
    update public.adaptation_surveys set status = 'cancelled'
     where application_id = new.id and status = 'pending';
  elsif new.dismissed_on is null and old.dismissed_on is not null and new.hired_at is not null then
    update public.adaptation_surveys set status = 'pending'
     where application_id = new.id and status = 'cancelled' and sent_at is null and completed_at is null;
  end if;
  return null;
end $$;

create trigger trg_applications_dismissal_adaptation
  after update of dismissed_on on public.applications
  for each row execute function app.applications_dismissal_adaptation();

-- Статистика звільнень для дашборда і «Мого столу».
-- p_mine — лише найми поточного рекрутера (його відгуки або його вакансії).
-- Права і простір — RLS (security invoker): рекрутер бачить лише свій простір.
create or replace function public.dismissal_stats(p_from date, p_to date, p_category text default null, p_mine boolean default false)
returns jsonb
language sql stable security invoker set search_path = '' as $$
with
  b as (select (now() at time zone 'Europe/Kyiv')::date as today),
  apps as (
    select a.id, (a.hired_at at time zone 'Europe/Kyiv')::date as hired_on, a.dismissed_on, a.dismissal_reasons
    from public.applications a
    join public.vacancies v on v.id = a.vacancy_id
    where a.deleted_at is null and v.deleted_at is null and a.hired_at is not null
      and (p_category is null or v.category = p_category)
      and (not p_mine or a.recruiter_id = auth.uid() or v.recruiter_id = auth.uid())
  ),
  gone as (select * from apps where dismissed_on between p_from and p_to),
  hired as (select * from apps where hired_on between p_from and p_to),
  -- Утримання 3 міс.: найняті за рік до кінця періоду, які вже могли б пропрацювати 3 місяці
  cohort as (select * from apps where hired_on <= p_to - 90 and hired_on > p_to - 365)
select jsonb_build_object(
  'dismissed', (select count(*) from gone),
  'early', (select count(*) from gone where dismissed_on - hired_on < 90),
  'reasons', coalesce((select jsonb_agg(jsonb_build_object('code', r, 'count', n) order by n desc, r)
                         from (select unnest(dismissal_reasons) as r, count(*) as n from gone group by 1) x), '[]'::jsonb),
  'hires', (select count(*) from hired),
  'hires_left', (select count(*) from hired, b where dismissed_on is not null and dismissed_on <= b.today),
  'hires_left_early', (select count(*) from hired, b where dismissed_on is not null and dismissed_on <= b.today and dismissed_on - hired_on < 90),
  'cohort', (select count(*) from cohort),
  'cohort_stayed', (select count(*) from cohort where dismissed_on is null or dismissed_on - hired_on >= 90)
)
$$;
grant execute on function public.dismissal_stats(date, date, text, boolean) to authenticated;
