-- =====================================================================
-- Бюджет на підбір у вигляді макета «KAN Finance»: джерело оплати витрати
-- (пряма оплата / з отриманих коштів), статус «Потребує доопрацювання» і погоджена сума,
-- надходження без заходу (загальні витрати), перерозподіл і компенсація, цільове
-- фінансування статті кошторису, підпис обкладинки фінансового кабінету заходу,
-- архів звітів.
-- =====================================================================

-- 1. Витрати
alter table public.budget_expenses
  add column if not exists funding_source text not null default 'direct' check (funding_source in ('direct', 'received')),
  add column if not exists approved_amount numeric(12,2) check (approved_amount is null or (approved_amount >= 0 and approved_amount <= 100000000));
comment on column public.budget_expenses.funding_source is 'Чим оплачено: direct — пряма оплата, received — з отриманих (цільових) коштів.';
comment on column public.budget_expenses.approved_amount is 'Сума, яку погодив керівник (якщо відрізняється від заявленої).';

alter table public.budget_expenses drop constraint if exists budget_expenses_status_check;
alter table public.budget_expenses add constraint budget_expenses_status_check
  check (status in ('planned', 'pending', 'approved', 'rework', 'paid', 'rejected'));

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
  -- Рішення керівника: погодити, відхилити, повернути на доопрацювання
  if new.status in ('approved', 'rejected', 'rework')
     and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    if auth.uid() is not null and not app.has_permission('budget.approve') then
      raise exception 'Погоджувати, відхиляти і повертати на доопрацювання може лише керівник з правом погодження' using errcode = '42501';
    end if;
    new.approved_by := auth.uid();
    new.approved_at := now();
  elsif tg_op = 'UPDATE' and new.approved_amount is distinct from old.approved_amount
        and auth.uid() is not null and not app.has_permission('budget.approve') then
    raise exception 'Погоджену суму змінює лише керівник з правом погодження' using errcode = '42501';
  elsif tg_op = 'UPDATE' and new.status in ('planned', 'pending') and old.status in ('approved', 'rejected', 'rework') then
    new.approved_by := null;
    new.approved_at := null;
  end if;
  new.title := trim(new.title);
  return new;
end $$;

-- 2. Надходження: можуть бути без заходу («Загальні витрати»), цільові на статтю кошторису,
--    а також перерозподіл і компенсація
alter table public.budget_funding
  add column if not exists workspace_id uuid not null default app.current_workspace() references public.workspaces(id),
  add column if not exists estimate_item_id uuid references public.budget_estimate_items(id) on delete set null,
  alter column project_id drop not null;
alter table public.budget_funding drop constraint if exists budget_funding_kind_check;
alter table public.budget_funding add constraint budget_funding_kind_check
  check (kind in ('income', 'refund', 'transfer', 'compensation'));
-- Перерозподіл записується парою рядків: мінус з одного напряму, плюс на інший
alter table public.budget_funding drop constraint if exists budget_funding_amount_check;
alter table public.budget_funding add constraint budget_funding_amount_check
  check (amount <> 0 and abs(amount) <= 100000000 and (amount > 0 or kind = 'transfer'));
comment on column public.budget_funding.kind is 'income — надходження (транш), refund — повернення, transfer — перерозподіл, compensation — компенсація.';
comment on column public.budget_funding.estimate_item_id is 'На яку статтю кошторису виділено кошти (цільове фінансування).';
create index if not exists ix_budget_funding_ws on public.budget_funding (workspace_id, received_on);

create or replace function app.check_budget_funding() returns trigger
language plpgsql set search_path = '' as $$
declare v_project uuid;
begin
  if new.estimate_item_id is not null then
    select project_id into v_project from public.budget_estimate_items where id = new.estimate_item_id;
    if new.project_id is null then
      new.project_id := v_project;
    elsif v_project is distinct from new.project_id then
      raise exception 'Стаття кошторису з іншого заходу' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_budget_funding_check on public.budget_funding;
create trigger trg_budget_funding_check before insert or update on public.budget_funding
  for each row execute function app.check_budget_funding();

drop policy if exists budget_funding_workspace on public.budget_funding;
create policy budget_funding_workspace on public.budget_funding as restrictive for all to authenticated
  using (workspace_id = any ((select app.visible_workspaces())::uuid[])) with check (app.member_of(workspace_id));

-- 3. Підпис на обкладинці фінансового кабінету заходу («KAN · CAREER»)
alter table public.growth_projects
  add column if not exists finance_label text check (finance_label is null or char_length(finance_label) <= 40);
comment on column public.growth_projects.finance_label is 'Підпис на обкладинці фінансового кабінету заходу в «Бюджеті на підбір».';

-- 4. Архів звітів
create table if not exists public.budget_reports (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default app.current_workspace() references public.workspaces(id),
  title        text not null check (length(trim(title)) between 2 and 200),
  kind         text not null check (length(kind) <= 40),
  params       jsonb not null default '{}'::jsonb,
  version      int not null default 1,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
comment on table public.budget_reports is 'Архів фінансових звітів бюджету: параметри звіту (період, розділи, захід) і версія.';
create index if not exists ix_budget_reports_ws on public.budget_reports (workspace_id, created_at desc);
alter table public.budget_reports enable row level security;
grant select, insert, update, delete on public.budget_reports to authenticated;
grant all on public.budget_reports to service_role;
create policy budget_reports_manage on public.budget_reports for all to authenticated
  using (app.has_permission('budget.manage')) with check (app.has_permission('budget.manage'));
create policy budget_reports_workspace on public.budget_reports as restrictive for all to authenticated
  using (workspace_id = any ((select app.visible_workspaces())::uuid[])) with check (app.member_of(workspace_id));

-- 5. Меню: розділи як у макеті
update public.menu_items set name = 'Огляд фінансів' where target_type = 'system' and target_ref = 'budget';
update public.menu_items set name = 'Фінансові звіти' where target_type = 'system' and target_ref = 'budget_reports';
insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select v.name, v.icon, v.ord, 'system', v.ref, 'budget.manage', false
from (values
  ('Івенти та проєкти',  'folder-kanban', 23, 'budget_events'),
  ('Чеки та документи',  'file-text',     23, 'budget_documents')
) as v(name, icon, ord, ref)
where not exists (select 1 from public.menu_items m where m.target_ref = v.ref);
