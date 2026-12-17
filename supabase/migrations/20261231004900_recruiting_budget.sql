-- =====================================================================
-- Бюджет на підбір: статті бюджету, план на місяць, реєстр витрат із погодженням
-- і документом, регулярні платежі з нагадуванням, кошторис заходу (проєкту участі)
-- з траншами і поверненнями.
--
-- Реклама вакансій у бюджет потрапляє сама — з рахунків «Витрат на пошук» (ad_invoices),
-- тому вручну витрату зі статтею «Реклама вакансій» не внести (щоб не порахувати двічі).
-- Бачать і ведуть бюджет ті, хто має право budget.manage (адміністратори);
-- погоджують і відхиляють витрати — budget.approve (суперадміністратор).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Статті бюджету (довідник, спільний для просторів, як «Джерела»)
-- ---------------------------------------------------------------------
create table public.budget_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 2 and 100),
  code        text unique check (code is null or code ~ '^[a-z_]{2,30}$'),
  color       text not null default '#2563EB' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order  int not null default 100,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
comment on table public.budget_categories is 'Статті бюджету на підбір. code=ads — «Реклама вакансій», рахується сама з «Витрат на пошук».';
create unique index ux_budget_categories_name on public.budget_categories (lower(name));

insert into public.budget_categories (name, code, color, sort_order) values
  ('Реклама вакансій',        'ads',      '#1D4ED8', 1),
  ('Сайти і бази резюме',     'boards',   '#0EA5E9', 2),
  ('AI-сервіси і програми',   'software', '#7C3AED', 3),
  ('Заходи і ярмарки',        'events',   '#0F766E', 4),
  ('Навчання команди',        'learning', '#16A34A', 5),
  ('Кадрові агенції',         'agencies', '#B45309', 6),
  ('Бонуси за рекомендацію',  'referral', '#DB2777', 7),
  ('Інше',                    'other',    '#64748B', 99)
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2. План бюджету: сума на статтю на місяць (місяць — перше число)
-- ---------------------------------------------------------------------
create table public.budget_plans (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default app.current_workspace() references public.workspaces(id),
  category_id  uuid not null references public.budget_categories(id) on delete restrict,
  month        date not null check (extract(day from month) = 1),
  amount       numeric(12,2) not null check (amount >= 0 and amount <= 100000000),
  updated_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_at   timestamptz not null default now(),
  unique (workspace_id, category_id, month)
);
comment on table public.budget_plans is 'План бюджету на підбір: сума на статтю на місяць.';
create trigger trg_budget_plans_updated before update on public.budget_plans
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------
-- 3. Кошторис заходу (проєкту участі): статті й підстатті, транші і повернення
-- ---------------------------------------------------------------------
create table public.budget_estimate_items (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.growth_projects(id) on delete cascade,
  parent_id   uuid references public.budget_estimate_items(id) on delete cascade,
  title       text not null check (length(trim(title)) between 1 and 300),
  quantity    numeric(12,2) check (quantity is null or quantity > 0),
  unit_price  numeric(12,2) check (unit_price is null or unit_price >= 0),
  planned     numeric(12,2) not null default 0 check (planned >= 0 and planned <= 100000000),
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);
comment on table public.budget_estimate_items is 'Кошторис заходу: стаття (parent_id null) і підстатті. planned = кількість × ціна, якщо обидві вказані.';
create index ix_budget_estimate_project on public.budget_estimate_items (project_id, sort_order);

create or replace function app.check_budget_estimate_item() returns trigger
language plpgsql set search_path = '' as $$
declare p public.budget_estimate_items;
begin
  if new.parent_id is not null then
    select * into p from public.budget_estimate_items where id = new.parent_id;
    if p.id is null or p.project_id <> new.project_id then
      raise exception 'Підстаття має належати тому самому кошторису' using errcode = 'check_violation';
    end if;
    if p.parent_id is not null then
      raise exception 'Кошторис має два рівні: стаття і підстаття' using errcode = 'check_violation';
    end if;
    if new.id = new.parent_id then
      raise exception 'Стаття не може бути підстаттею самої себе' using errcode = 'check_violation';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.project_id <> old.project_id then
    raise exception 'Статтю не можна перенести в інший кошторис' using errcode = 'check_violation';
  end if;
  if new.quantity is not null and new.unit_price is not null then
    new.planned := round(new.quantity * new.unit_price, 2);
  end if;
  new.title := trim(new.title);
  return new;
end $$;
create trigger trg_budget_estimate_check before insert or update on public.budget_estimate_items
  for each row execute function app.check_budget_estimate_item();

create table public.budget_funding (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.growth_projects(id) on delete cascade,
  kind         text not null default 'income' check (kind in ('income', 'refund')),
  amount       numeric(12,2) not null check (amount > 0 and amount <= 100000000),
  received_on  date not null,
  source       text check (source is null or length(source) <= 200),
  comment      text check (comment is null or length(comment) <= 1000),
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
comment on table public.budget_funding is 'Отримані на захід кошти (транші) і повернення невикористаних.';
create index ix_budget_funding_project on public.budget_funding (project_id, received_on);

-- ---------------------------------------------------------------------
-- 4. Регулярні платежі (підписки на сайти, AI-сервіси тощо)
-- ---------------------------------------------------------------------
create table public.budget_recurring (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null default app.current_workspace() references public.workspaces(id),
  category_id     uuid not null references public.budget_categories(id) on delete restrict,
  name            text not null check (length(trim(name)) between 2 and 200),
  vendor          text check (vendor is null or length(vendor) <= 200),
  amount          numeric(12,2) not null check (amount > 0 and amount <= 100000000),
  period          text not null default 'month' check (period in ('month', 'quarter', 'half_year', 'year')),
  next_date       date not null,
  remind_days     int not null default 3 check (remind_days between 0 and 60),
  legal_entity_id uuid references public.legal_entities(id) on delete set null,
  is_active       boolean not null default true,
  comment         text check (comment is null or length(comment) <= 1000),
  task_id         uuid references public.recruiter_tasks(id) on delete set null,
  created_by      uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
comment on table public.budget_recurring is 'Регулярні платежі бюджету на підбір. task_id — нагадування в «Моїх задачах» того, хто веде платіж.';
create index ix_budget_recurring_ws on public.budget_recurring (workspace_id, next_date);
create trigger trg_budget_recurring_updated before update on public.budget_recurring
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------
-- 5. Реєстр витрат
-- ---------------------------------------------------------------------
create table public.budget_expenses (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null default app.current_workspace() references public.workspaces(id),
  category_id      uuid not null references public.budget_categories(id) on delete restrict,
  title            text not null check (length(trim(title)) between 2 and 300),
  amount           numeric(12,2) not null check (amount > 0 and amount <= 100000000),
  expense_date     date not null,
  status           text not null default 'planned' check (status in ('planned', 'pending', 'approved', 'paid', 'rejected')),
  vendor           text check (vendor is null or length(vendor) <= 200),
  number           text check (number is null or length(number) <= 100),
  legal_entity_id  uuid references public.legal_entities(id) on delete set null,
  vacancy_id       uuid references public.vacancies(id) on delete set null,
  project_id       uuid references public.growth_projects(id) on delete set null,
  estimate_item_id uuid references public.budget_estimate_items(id) on delete set null,
  recurring_id     uuid references public.budget_recurring(id) on delete set null,
  comment          text check (comment is null or length(comment) <= 1000),
  approval_note    text check (approval_note is null or length(approval_note) <= 1000),
  approved_by      uuid references public.profiles(id) on delete set null,
  approved_at      timestamptz,
  file_path        text check (file_path is null or length(file_path) <= 500),
  file_name        text check (file_name is null or length(file_name) <= 300),
  file_size        int check (file_size is null or file_size between 0 and 26214400),
  mime_type        text check (mime_type is null or length(mime_type) <= 200),
  created_by       uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
comment on table public.budget_expenses is 'Витрати бюджету на підбір: заплановані, на погодженні, погоджені, оплачені, відхилені. expense_date — дата оплати (планова або фактична).';
comment on column public.budget_expenses.file_path is 'Чек / рахунок / акт у приватному сховищі budget.';
create index ix_budget_expenses_ws on public.budget_expenses (workspace_id, expense_date desc);
create index ix_budget_expenses_vacancy on public.budget_expenses (vacancy_id) where vacancy_id is not null;
create index ix_budget_expenses_project on public.budget_expenses (project_id) where project_id is not null;
create index ix_budget_expenses_recurring on public.budget_expenses (recurring_id) where recurring_id is not null;
create trigger trg_budget_expenses_updated before update on public.budget_expenses
  for each row execute function app.set_updated_at();

create or replace function app.check_budget_expense() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_ws uuid;
  v_project uuid;
begin
  if tg_op = 'UPDATE' and new.workspace_id is distinct from old.workspace_id then
    raise exception 'Простір запису змінювати не можна' using errcode = 'check_violation';
  end if;
  select code into v_code from public.budget_categories where id = new.category_id;
  if v_code = 'ads' and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id) then
    raise exception 'Реклама вакансій рахується сама з «Витрат на пошук» — внесіть рахунок там' using errcode = 'check_violation';
  end if;
  if new.vacancy_id is not null then
    select workspace_id into v_ws from public.vacancies where id = new.vacancy_id;
    if v_ws is distinct from new.workspace_id then
      raise exception 'Вакансія з іншого простору' using errcode = 'check_violation';
    end if;
  end if;
  if new.estimate_item_id is not null then
    select project_id into v_project from public.budget_estimate_items where id = new.estimate_item_id;
    new.project_id := v_project;
  end if;
  -- Погодити чи відхилити може лише той, хто має право погодження
  if new.status in ('approved', 'rejected')
     and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    if auth.uid() is not null and not app.has_permission('budget.approve') then
      raise exception 'Погоджувати і відхиляти витрати може лише керівник з правом погодження' using errcode = '42501';
    end if;
    new.approved_by := auth.uid();
    new.approved_at := now();
  elsif tg_op = 'UPDATE' and new.status not in ('approved', 'rejected', 'paid') and old.status in ('approved', 'rejected') then
    -- Повернули на доопрацювання — позначка погодження знімається
    new.approved_by := null;
    new.approved_at := null;
  end if;
  new.title := trim(new.title);
  return new;
end $$;
create trigger trg_budget_expenses_check before insert or update on public.budget_expenses
  for each row execute function app.check_budget_expense();

-- ---------------------------------------------------------------------
-- Доступ
-- ---------------------------------------------------------------------
insert into public.permissions (code, module, name) values
  ('budget.manage',  'analytics', 'Бюджет на підбір: план, витрати, регулярні платежі, кошториси заходів'),
  ('budget.approve', 'analytics', 'Погодження і відхилення витрат бюджету на підбір')
on conflict (code) do nothing;

alter table public.role_permissions disable trigger trg_role_permissions_guard;
insert into public.role_permissions (role_id, permission_code, scope)
select r.id, p.code, 'all' from public.roles r cross join (values ('budget.manage'), ('budget.approve')) p(code)
where r.code = 'super_admin'
on conflict do nothing;
alter table public.role_permissions enable trigger trg_role_permissions_guard;
insert into public.role_permissions (role_id, permission_code, scope)
select r.id, 'budget.manage', 'all' from public.roles r where r.code = 'admin'
on conflict do nothing;

alter table public.budget_categories enable row level security;
alter table public.budget_plans enable row level security;
alter table public.budget_estimate_items enable row level security;
alter table public.budget_funding enable row level security;
alter table public.budget_recurring enable row level security;
alter table public.budget_expenses enable row level security;
grant select, insert, update on public.budget_categories to authenticated;
grant select, insert, update, delete on public.budget_plans, public.budget_estimate_items, public.budget_funding,
  public.budget_recurring, public.budget_expenses to authenticated;
grant all on public.budget_categories, public.budget_plans, public.budget_estimate_items, public.budget_funding,
  public.budget_recurring, public.budget_expenses to service_role;

create policy budget_categories_select on public.budget_categories for select to authenticated using (app.is_active_user());
create policy budget_categories_insert on public.budget_categories for insert to authenticated
  with check (app.has_permission('budget.manage') or app.has_permission('settings.manage'));
create policy budget_categories_update on public.budget_categories for update to authenticated
  using (app.has_permission('budget.manage') or app.has_permission('settings.manage'))
  with check (app.has_permission('budget.manage') or app.has_permission('settings.manage'));

-- Статтю «Реклама вакансій» не перейменувати в іншу системну і не вимкнути
create or replace function app.keep_budget_category_code() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.code := old.code;
  if old.code = 'ads' and not new.is_active then
    raise exception 'Статтю «Реклама вакансій» вимкнути не можна — вона рахується з «Витрат на пошук»' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_budget_categories_code before update on public.budget_categories
  for each row execute function app.keep_budget_category_code();

do $$
declare t text;
begin
  foreach t in array array['budget_plans', 'budget_recurring', 'budget_expenses'] loop
    execute format('create policy %1$s_manage on public.%1$s for all to authenticated
                      using (app.has_permission(''budget.manage'')) with check (app.has_permission(''budget.manage''))', t);
    execute format('create policy %1$s_workspace on public.%1$s as restrictive for all to authenticated
                      using (workspace_id = any ((select app.visible_workspaces())::uuid[])) with check (app.member_of(workspace_id))', t);
  end loop;
  foreach t in array array['budget_estimate_items', 'budget_funding'] loop
    execute format('create policy %1$s_manage on public.%1$s for all to authenticated
                      using (app.has_permission(''budget.manage'')) with check (app.has_permission(''budget.manage''))', t);
  end loop;
end $$;

-- Сховище для чеків і рахунків
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('budget', 'budget', false, 20971520, array[
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/plain', 'text/csv',
      'image/jpeg', 'image/png', 'image/webp',
      'application/zip'
    ])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  else
    raise notice 'Схема storage відсутня (локальний тест) — bucket не створено';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Меню: група «Бюджет на підбір»
-- ---------------------------------------------------------------------
insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select v.name, v.icon, v.ord, 'system', v.ref, 'budget.manage', false
from (values
  ('Огляд бюджету',      'piggy-bank',     20, 'budget'),
  ('Реєстр витрат',      'receipt',        21, 'budget_expenses'),
  ('Регулярні платежі',  'repeat',         22, 'budget_recurring'),
  ('Календар оплат',     'calendar-clock', 23, 'budget_calendar'),
  ('Звіти бюджету',      'file-chart',     24, 'budget_reports')
) as v(name, icon, ord, ref)
where not exists (select 1 from public.menu_items m where m.target_ref = v.ref);
