-- =====================================================================
-- Онбординг: конструктор власних опитувальників для колег.
-- Рекрутер / адміністратор складає опитувальник (назва, опис, питання),
-- колеги заповнюють його за посиланням (вхід у CRM не потрібен),
-- результати показуються на дашборді «Онбординг».
--
-- Питання зберігаються в самому опитувальнику (jsonb-масив):
--   { id, text, kind: scale|text|choice|yesno, options[], required, sort_order }
-- Кожна відповідь зберігає копію питань на момент заповнення, тож
-- зміна опитувальника не псує вже зібрані результати.
-- =====================================================================
create table public.onboarding_forms (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null default app.current_workspace() references public.workspaces(id),
  title         text not null check (length(trim(title)) between 2 and 200),
  description   text check (description is null or length(description) <= 2000),
  questions     jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 60),
  status        text not null default 'active' check (status in ('draft', 'active', 'closed')),
  anonymous     boolean not null default false,
  token         text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_by    uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
comment on table public.onboarding_forms is 'Власні опитувальники онбордингу (конструктор): draft — чернетка, active — приймає відповіді, closed — завершено.';
comment on column public.onboarding_forms.anonymous is 'Анонімне опитування: ім’я того, хто заповнює, не запитується.';
create index ix_onboarding_forms_ws on public.onboarding_forms (workspace_id, created_at desc);
create trigger trg_onboarding_forms_updated before update on public.onboarding_forms
  for each row execute function app.set_updated_at();

create table public.onboarding_form_responses (
  id               uuid primary key default gen_random_uuid(),
  form_id          uuid not null references public.onboarding_forms(id) on delete cascade,
  workspace_id     uuid not null references public.workspaces(id),
  respondent_name  text check (respondent_name is null or length(respondent_name) <= 200),
  questions        jsonb not null,
  answers          jsonb not null,
  filled_by        text not null default 'link' check (filled_by in ('link', 'hr')),
  filled_by_user   uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now()
);
comment on table public.onboarding_form_responses is 'Відповіді на власні опитувальники онбордингу (копія питань + відповіді).';
create index ix_onboarding_form_responses_form on public.onboarding_form_responses (form_id, created_at desc);

-- Простір відповіді — завжди простір опитувальника
create or replace function app.onboarding_response_ws() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select workspace_id into new.workspace_id from public.onboarding_forms where id = new.form_id;
  if new.workspace_id is null then
    raise exception 'Опитувальник не знайдено' using errcode = 'P0002';
  end if;
  return new;
end $$;
create trigger trg_onboarding_response_ws before insert on public.onboarding_form_responses
  for each row execute function app.onboarding_response_ws();

-- Простір опитувальника не змінюється
create or replace function app.onboarding_form_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'Простір запису змінювати не можна' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_onboarding_form_guard before update on public.onboarding_forms
  for each row execute function app.onboarding_form_guard();

alter table public.onboarding_forms enable row level security;
alter table public.onboarding_form_responses enable row level security;
grant select, insert, update, delete on public.onboarding_forms to authenticated;
grant select, insert, delete on public.onboarding_form_responses to authenticated;
grant all on public.onboarding_forms, public.onboarding_form_responses to service_role;

-- Складають опитувальники і бачать відповіді ті, хто веде кандидатів (рекрутери, HR, адміністратори).
-- Керівники-замовники відповідей колег не бачать.
create policy onboarding_forms_all on public.onboarding_forms for all to authenticated
  using (app.has_permission('applications.update')) with check (app.has_permission('applications.update'));
create policy onboarding_forms_workspace on public.onboarding_forms as restrictive for all to authenticated
  using (workspace_id = any ((select app.visible_workspaces())::uuid[])) with check (app.member_of(workspace_id));

create policy onboarding_form_responses_all on public.onboarding_form_responses for all to authenticated
  using (app.has_permission('applications.update')) with check (app.has_permission('applications.update'));
create policy onboarding_form_responses_workspace on public.onboarding_form_responses as restrictive for all to authenticated
  using (workspace_id = any ((select app.visible_workspaces())::uuid[])) with check (app.member_of(workspace_id));
