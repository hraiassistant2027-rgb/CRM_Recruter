-- =====================================================================
-- Адаптація: після працевлаштування — анкета через 1 місяць і через 2 місяці.
-- Анкету працівник заповнює за посиланням (без входу в CRM) або HR заповнює за нього.
-- =====================================================================
create table public.adaptation_questions (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null default app.current_workspace() references public.workspaces(id),
  round         smallint not null default 0 check (round in (0, 1, 2)), -- 0 — в обох анкетах
  sort_order    int not null default 0,
  text          text not null check (length(trim(text)) between 3 and 500),
  kind          text not null default 'scale' check (kind in ('scale', 'text', 'choice', 'yesno')),
  options       text[] not null default '{}',
  is_active     boolean not null default true,
  created_at    timestamptz not null default now()
);
comment on table public.adaptation_questions is 'Питання анкет адаптації (scale — оцінка 1–5).';

create table public.adaptation_surveys (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references public.workspaces(id),
  application_id     uuid not null references public.applications(id) on delete cascade,
  candidate_id       uuid not null references public.candidates(id) on delete cascade,
  round              smallint not null check (round in (1, 2)),
  due_on             date not null,
  token              text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  status             text not null default 'pending' check (status in ('pending', 'sent', 'completed', 'cancelled')),
  sent_at            timestamptz,
  sent_to            text,
  reminded_at        timestamptz,
  hr_notified_at     timestamptz,
  completed_at       timestamptz,
  filled_by          text check (filled_by in ('employee', 'hr')),
  filled_by_user     uuid references public.profiles(id) on delete set null,
  questions          jsonb,
  answers            jsonb,
  created_at         timestamptz not null default now(),
  unique (application_id, round)
);
comment on table public.adaptation_surveys is 'Анкети адаптації працівників (1-й і 2-й місяць).';
create index ix_adaptation_due on public.adaptation_surveys (status, due_on);

alter table public.adaptation_questions enable row level security;
alter table public.adaptation_surveys enable row level security;
grant select, insert, update, delete on public.adaptation_questions to authenticated;
grant select, update on public.adaptation_surveys to authenticated;
grant all on public.adaptation_questions, public.adaptation_surveys to service_role;

create policy adaptation_questions_select on public.adaptation_questions for select to authenticated using (app.is_active_user());
create policy adaptation_questions_write on public.adaptation_questions for all to authenticated
  using (app.has_permission('settings.manage')) with check (app.has_permission('settings.manage'));
create policy adaptation_questions_workspace on public.adaptation_questions as restrictive for all to authenticated
  using (workspace_id = any ((select app.visible_workspaces())::uuid[])) with check (app.member_of(workspace_id));

create policy adaptation_surveys_select on public.adaptation_surveys for select to authenticated
  using (app.has_permission('applications.read') and app.can_read_candidate_id(candidate_id));
create policy adaptation_surveys_update on public.adaptation_surveys for update to authenticated
  using (app.has_permission('applications.update') and app.can_read_candidate_id(candidate_id));
create policy adaptation_surveys_workspace on public.adaptation_surveys as restrictive for all to authenticated
  using (workspace_id = any ((select app.visible_workspaces())::uuid[]));

-- Після працевлаштування — дві анкети (через місяць і через два)
create or replace function app.schedule_adaptation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid;
begin
  if new.hired_at is not null and (tg_op = 'INSERT' or old.hired_at is null) then
    select workspace_id into v_ws from public.vacancies where id = new.vacancy_id;
    insert into public.adaptation_surveys (workspace_id, application_id, candidate_id, round, due_on)
    values (v_ws, new.id, new.candidate_id, 1, ((new.hired_at at time zone 'Europe/Kyiv')::date + interval '1 month')::date),
           (v_ws, new.id, new.candidate_id, 2, ((new.hired_at at time zone 'Europe/Kyiv')::date + interval '2 months')::date)
    on conflict (application_id, round) do nothing;
  elsif new.hired_at is null and old.hired_at is not null then
    -- найм скасовано — незаповнені анкети більше не потрібні
    update public.adaptation_surveys set status = 'cancelled' where application_id = new.id and status in ('pending', 'sent');
  end if;
  return new;
end $$;
create trigger trg_applications_adaptation after insert or update of hired_at on public.applications
  for each row execute function app.schedule_adaptation();

-- Уже працевлаштовані за останні 2 місяці теж отримають анкети
insert into public.adaptation_surveys (workspace_id, application_id, candidate_id, round, due_on)
select v.workspace_id, a.id, a.candidate_id, r.round,
       ((a.hired_at at time zone 'Europe/Kyiv')::date + make_interval(months => r.round))::date
from public.applications a
join public.vacancies v on v.id = a.vacancy_id
cross join (values (1), (2)) r(round)
where a.hired_at is not null and a.deleted_at is null and a.hired_at > now() - interval '2 months'
on conflict (application_id, round) do nothing;

-- Типова анкета (питання можна змінити в розділі «Адаптація» → «Питання анкети»)
insert into public.adaptation_questions (workspace_id, round, sort_order, text, kind, options)
select w.id, q.round, q.ord, q.text, q.kind, q.options
from public.workspaces w
cross join (values
  (0, 1,  'Наскільки ви задоволені роботою в компанії загалом?', 'scale', '{}'::text[]),
  (0, 2,  'Наскільки робота відповідає вашим очікуванням після співбесіди?', 'scale', '{}'),
  (0, 3,  'Наскільки зрозумілі ваші обов’язки і завдання?', 'scale', '{}'),
  (0, 4,  'Як оцінюєте підтримку безпосереднього керівника?', 'scale', '{}'),
  (0, 5,  'Як оцінюєте атмосферу в колективі?', 'scale', '{}'),
  (0, 6,  'Наскільки вас влаштовують умови праці (робоче місце, обладнання, графік)?', 'scale', '{}'),
  (1, 7,  'Чи вистачило вам інформації та навчання в перший місяць?', 'yesno', '{}'),
  (2, 7,  'Чи бачите ви себе в компанії через рік?', 'choice', '{"Так","Скоріше так","Скоріше ні","Ні"}'),
  (0, 8,  'Чи порекомендували б ви компанію знайомим як роботодавця?', 'scale', '{}'),
  (0, 9,  'Що варто покращити? Ваші побажання і коментарі', 'text', '{}')
) as q(round, ord, text, kind, options)
where not exists (select 1 from public.adaptation_questions aq where aq.workspace_id = w.id);

insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select 'Адаптація', 'heart-handshake', 10, 'system', 'adaptation', 'applications.read', false
where not exists (select 1 from public.menu_items where target_ref = 'adaptation');
