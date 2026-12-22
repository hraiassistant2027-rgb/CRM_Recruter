-- =====================================================================
-- «Бюджет на підбір», правки №07 і №08:
--   №07 — напрями фінансування: не лише івент / стаття кошторису, а й регулярний платіж, окрема витрата,
--         стаття бюджету (категорія з підстаттями) і «Загальні витрати»; перерозподіл — одна операція;
--   №08 — компенсація особистих витрат співробітнику: окрема операція, прив'язана до витрати,
--         часткові компенсації, джерело коштів (компанія напряму / з отриманих коштів).
-- =====================================================================

-- 1. Підстатті в довіднику «Статті бюджету на підбір» (новий напрям = стаття або підстаття цього довідника)
alter table public.budget_categories
  add column if not exists parent_id uuid references public.budget_categories(id) on delete restrict,
  add column if not exists comment text check (comment is null or length(comment) <= 500);
comment on column public.budget_categories.parent_id is 'Підстаття: батьківська стаття бюджету (один рівень вкладеності).';

create or replace function app.check_budget_category_parent() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.parent_id is not null then
    if new.parent_id = new.id or exists (select 1 from public.budget_categories p where p.id = new.parent_id and p.parent_id is not null) then
      raise exception 'Підстаття може бути лише в статті першого рівня' using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.budget_categories k where k.parent_id = new.id) then
      raise exception 'Стаття з підстаттями не може сама стати підстаттею' using errcode = 'check_violation';
    end if;
  end if;
  new.name := trim(new.name);
  return new;
end $$;
drop trigger if exists trg_budget_categories_parent on public.budget_categories;
create trigger trg_budget_categories_parent before insert or update on public.budget_categories
  for each row execute function app.check_budget_category_parent();

-- 2. Напрям запису фінансування: стаття кошторису / івент / регулярний платіж / витрата / стаття бюджету / «Загальні витрати»
alter table public.budget_funding
  add column if not exists recurring_id uuid references public.budget_recurring(id) on delete set null,
  add column if not exists expense_id uuid references public.budget_expenses(id) on delete set null,
  add column if not exists category_id uuid references public.budget_categories(id) on delete set null,
  add column if not exists transfer_id uuid,
  add column if not exists recipient text check (recipient is null or length(trim(recipient)) between 2 and 200),
  add column if not exists comp_source text check (comp_source is null or comp_source in ('direct', 'received'));
comment on column public.budget_funding.recurring_id is 'Напрям: регулярний платіж (сервіс).';
comment on column public.budget_funding.expense_id is 'Напрям: окрема витрата. Для компенсації — витрата, за яку компенсовано.';
comment on column public.budget_funding.category_id is 'Напрям: стаття бюджету (категорія або підстаття).';
comment on column public.budget_funding.transfer_id is 'Перерозподіл: спільний номер операції для пари записів (мінус / плюс).';
comment on column public.budget_funding.recipient is 'Компенсація: кому компенсовано (ПІБ співробітника).';
comment on column public.budget_funding.comp_source is 'Компенсація: direct — компанія напряму, received — з отриманих коштів.';
comment on column public.budget_funding.kind is 'income — надходження (транш), refund — повернення, transfer — перерозподіл, compensation — компенсація співробітнику особистих витрат.';
create index if not exists ix_budget_funding_expense on public.budget_funding (expense_id) where expense_id is not null;
create index if not exists ix_budget_funding_recurring on public.budget_funding (recurring_id) where recurring_id is not null;
create index if not exists ix_budget_funding_transfer on public.budget_funding (transfer_id) where transfer_id is not null;

-- Хто оплатив витрату особистими коштами
alter table public.budget_expenses
  add column if not exists paid_by text check (paid_by is null or length(trim(paid_by)) between 2 and 200);
comment on column public.budget_expenses.paid_by is 'Особисті кошти: ПІБ співробітника, який оплатив витрату.';

-- Раніше «Компенсація» у фінансуванні означала надходження коштів — такі записи стають «Надходженням»
update public.budget_funding set kind = 'income' where kind = 'compensation' and expense_id is null;

-- Позначка «Компенсовано з отриманих коштів» у витраті стає операцією компенсації на всю суму
insert into public.budget_funding (workspace_id, project_id, estimate_item_id, kind, amount, received_on, expense_id, recipient, comp_source, comment)
select e.workspace_id, e.project_id, e.estimate_item_id, 'compensation', e.amount, e.compensated_at, e.id, e.paid_by, 'received',
       'Перенесено з позначки «Компенсовано»'
  from public.budget_expenses e
 where e.funding_source = 'personal' and e.compensated_at is not null
   and not exists (select 1 from public.budget_funding f where f.kind = 'compensation' and f.expense_id = e.id);

create or replace function app.check_budget_funding() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_project uuid;
  v_ws uuid;
  v_exp record;
  v_done numeric;
  v_targets int;
begin
  if tg_op = 'UPDATE' and new.workspace_id is distinct from old.workspace_id then
    raise exception 'Простір запису змінювати не можна' using errcode = 'check_violation';
  end if;
  if new.kind = 'compensation' and tg_op = 'UPDATE' and new.expense_id is null and old.expense_id is not null then
    return new; -- витрату видалено: запис компенсації лишається в русі коштів
  end if;
  if new.kind = 'compensation' then
    -- Компенсація співробітнику: лише за витрату з особистих коштів і не більше за залишок заборгованості
    if new.expense_id is null then
      raise exception 'Оберіть витрату, за яку компенсуєте' using errcode = 'check_violation';
    end if;
    if new.comp_source is null then
      raise exception 'Оберіть джерело коштів для компенсації' using errcode = 'check_violation';
    end if;
    if auth.uid() is not null and new.recipient is null then
      raise exception 'Вкажіть, кому компенсовано' using errcode = 'check_violation';
    end if;
    select id, workspace_id, amount, funding_source, status into v_exp from public.budget_expenses where id = new.expense_id for update;
    if v_exp.id is null or v_exp.workspace_id is distinct from new.workspace_id then
      raise exception 'Витрату не знайдено' using errcode = 'check_violation';
    end if;
    if v_exp.funding_source <> 'personal' then
      raise exception 'Компенсувати можна лише витрату, оплачену особистими коштами співробітника' using errcode = 'check_violation';
    end if;
    select coalesce(sum(amount), 0) into v_done from public.budget_funding
     where kind = 'compensation' and expense_id = new.expense_id and id <> new.id;
    if v_done + new.amount > v_exp.amount then
      raise exception 'Сума більша за залишок заборгованості (% грн)', to_char(v_exp.amount - v_done, 'FM999999990.00') using errcode = 'check_violation';
    end if;
  else
    new.recipient := null;
    new.comp_source := null;
    v_targets := (new.recurring_id is not null)::int + (new.expense_id is not null)::int + (new.category_id is not null)::int
               + (new.estimate_item_id is not null)::int;
    if v_targets > 1 and not (new.expense_id is not null and new.recurring_id is null and new.category_id is null) then
      raise exception 'Оберіть один напрям' using errcode = 'check_violation';
    end if;
    -- Кошти на окрему витрату належать і заходу / статті цієї витрати
    if new.expense_id is not null then
      select project_id, estimate_item_id, workspace_id into v_exp from public.budget_expenses where id = new.expense_id;
      if v_exp.workspace_id is distinct from new.workspace_id then
        raise exception 'Витрата з іншого простору' using errcode = 'check_violation';
      end if;
      new.project_id := v_exp.project_id;
      new.estimate_item_id := v_exp.estimate_item_id;
    end if;
    if new.recurring_id is not null then
      select workspace_id into v_ws from public.budget_recurring where id = new.recurring_id;
      if v_ws is distinct from new.workspace_id then
        raise exception 'Регулярний платіж з іншого простору' using errcode = 'check_violation';
      end if;
      new.project_id := null;
    end if;
    if new.category_id is not null then
      new.project_id := null;
    end if;
  end if;
  if new.estimate_item_id is not null then
    select project_id into v_project from public.budget_estimate_items where id = new.estimate_item_id;
    if new.project_id is null then
      new.project_id := v_project;
    elsif v_project is distinct from new.project_id then
      raise exception 'Стаття кошторису з іншого заходу' using errcode = 'check_violation';
    end if;
  end if;
  if tg_op = 'INSERT' and new.kind = 'transfer' and new.transfer_id is null then
    raise exception 'Перерозподіл записується однією операцією' using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- Перерозподіл: обидві половини однієї операції мають бути разом (сума по операції = 0)
create or replace function app.check_budget_transfer_pair() returns trigger
language plpgsql set search_path = '' as $$
declare v_sum numeric;
begin
  select coalesce(sum(amount), 0) into v_sum from public.budget_funding where transfer_id = coalesce(new.transfer_id, old.transfer_id);
  if v_sum <> 0 then
    raise exception 'Перерозподіл має списати і зарахувати однакову суму' using errcode = 'check_violation';
  end if;
  return null;
end $$;
-- Перевірка в кінці оператора: обидві половини записуються (і видаляються) одним оператором
drop trigger if exists trg_budget_transfer_pair on public.budget_funding;
create constraint trigger trg_budget_transfer_pair after insert or update or delete on public.budget_funding
  deferrable initially immediate
  for each row when (pg_trigger_depth() = 0) execute function app.check_budget_transfer_pair();

-- Наявні перерозподіли (пари без номера) отримують спільний номер: пари за датою, сумою і часом запису
with t as (
  select id, received_on, abs(amount) a, created_at, sign(amount) s,
         row_number() over (partition by received_on, abs(amount), sign(amount) order by created_at, id) rn
    from public.budget_funding where kind = 'transfer' and transfer_id is null
), p as (
  select m.id mid, pl.id pid from t m join t pl
    on m.s < 0 and pl.s > 0 and m.received_on = pl.received_on and m.a = pl.a and m.rn = pl.rn
)
update public.budget_funding f set transfer_id = x.tid
  from (select mid, pid, gen_random_uuid() tid from p) x
 where f.id in (x.mid, x.pid);
