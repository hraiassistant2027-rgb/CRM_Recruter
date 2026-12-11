-- =====================================================================
-- Витрати на пошук: рахунки за публікації вакансій (robota.ua, Work.ua, OLX, газети…)
-- і публікації, прив'язані до вакансій. Звіт (собівартість вакансії, ціна найму,
-- порівняння сайтів, залишки пакетів) рахує інтерфейс з цих двох таблиць.
--
-- Як рахується ціна однієї публікації:
--   • пакет (рахунок на N публікацій)  — сума рахунку ÷ N (100 000 ÷ 60 = 1 666,67);
--   • підписка (оплата за період)      — сума рахунку ÷ скільки публікацій зроблено за підпискою,
--                                        тобто підписка ділиться між вакансіями, які нею скористались.
-- Джерело рахунку — з довідника «Джерела кандидатів», щоб порівнювати витрати з тим,
-- звідки прийшли найняті кандидати.
-- =====================================================================

-- Джерела, яких ще немає в довіднику
insert into public.sources (name, sort_order, color)
select v.name, v.ord, v.color
from (values ('OLX', 10, '#7C3AED'), ('Газети', 11, '#B45309')) as v(name, ord, color)
where not exists (select 1 from public.sources s where lower(s.name) = lower(v.name));

create table public.ad_invoices (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null default app.current_workspace() references public.workspaces(id),
  source_id        uuid not null references public.sources(id),
  legal_entity_id  uuid references public.legal_entities(id) on delete set null,
  number           text check (number is null or length(number) <= 100),
  amount           numeric(12,2) not null check (amount > 0),
  paid_on          date not null,
  kind             text not null default 'package' check (kind in ('package', 'subscription')),
  publications     int check (publications is null or publications between 1 and 100000),
  valid_until      date,
  period_from      date,
  period_to        date,
  comment          text check (comment is null or length(comment) <= 1000),
  created_by       uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (kind <> 'package' or publications is not null),
  check (kind <> 'subscription' or (period_from is not null and period_to is not null and period_to >= period_from))
);
comment on table public.ad_invoices is 'Рахунки за публікації вакансій: пакет на N публікацій (до дати) або підписка за період.';
comment on column public.ad_invoices.publications is 'Скільки публікацій у пакеті (для підписки не задається).';
comment on column public.ad_invoices.valid_until is 'До якої дати пакет можна використати; невикористані після неї — «згоріли».';
create index ix_ad_invoices_ws on public.ad_invoices (workspace_id, paid_on desc);
create trigger trg_ad_invoices_updated before update on public.ad_invoices
  for each row execute function app.set_updated_at();

create table public.ad_publications (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null default app.current_workspace() references public.workspaces(id),
  invoice_id    uuid not null references public.ad_invoices(id) on delete restrict,
  vacancy_id    uuid not null references public.vacancies(id) on delete cascade,
  published_on  date not null default ((now() at time zone 'Europe/Kyiv')::date),
  quantity      int not null default 1 check (quantity between 1 and 1000),
  note          text check (note is null or length(note) <= 500),
  created_by    uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now()
);
comment on table public.ad_publications is 'Публікації вакансії за рахунком (з пакета або підписки). quantity — скільки публікацій списано.';
create index ix_ad_publications_invoice on public.ad_publications (invoice_id);
create index ix_ad_publications_vacancy on public.ad_publications (vacancy_id);

-- Перевірки публікації: той самий простір, у пакеті ще є публікації, дата в межах пакета / підписки
create or replace function app.check_ad_publication() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  inv public.ad_invoices;
  v_ws uuid;
  v_used int;
begin
  select * into inv from public.ad_invoices where id = new.invoice_id for update;
  select workspace_id into v_ws from public.vacancies where id = new.vacancy_id;
  if inv.id is null or v_ws is null then
    raise exception 'Рахунок або вакансію не знайдено' using errcode = 'P0002';
  end if;
  if inv.workspace_id <> v_ws then
    raise exception 'Рахунок і вакансія належать до різних просторів' using errcode = 'check_violation';
  end if;
  new.workspace_id := v_ws;
  if inv.kind = 'package' then
    if new.published_on < inv.paid_on then
      raise exception 'Дата публікації раніше за дату оплати рахунку (%)', to_char(inv.paid_on, 'DD.MM.YYYY') using errcode = 'check_violation';
    end if;
    if inv.valid_until is not null and new.published_on > inv.valid_until then
      raise exception 'Пакет діяв до %, публікацію з нього вже не зробити', to_char(inv.valid_until, 'DD.MM.YYYY') using errcode = 'check_violation';
    end if;
    select coalesce(sum(p.quantity), 0) into v_used from public.ad_publications p
    where p.invoice_id = inv.id and p.id <> new.id;
    if v_used + new.quantity > inv.publications then
      raise exception 'У пакеті залишилось % публікацій з %', greatest(inv.publications - v_used, 0), inv.publications using errcode = 'check_violation';
    end if;
  elsif new.published_on not between inv.period_from and inv.period_to then
    raise exception 'Підписка діє з % по %', to_char(inv.period_from, 'DD.MM.YYYY'), to_char(inv.period_to, 'DD.MM.YYYY') using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_ad_publications_check before insert or update on public.ad_publications
  for each row execute function app.check_ad_publication();

-- Зменшити пакет менше за вже використане не можна
create or replace function app.check_ad_invoice() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_used int;
begin
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'Простір запису змінювати не можна' using errcode = 'check_violation';
  end if;
  select coalesce(sum(quantity), 0) into v_used from public.ad_publications where invoice_id = new.id;
  if v_used > 0 and new.kind <> old.kind then
    raise exception 'За цим рахунком уже є публікації — тип рахунку змінити не можна' using errcode = 'check_violation';
  end if;
  if new.kind = 'package' and v_used > new.publications then
    raise exception 'З пакета вже використано % публікацій — менше вказати не можна', v_used using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_ad_invoices_check before update on public.ad_invoices
  for each row execute function app.check_ad_invoice();

-- Хто може записати публікацію: той, хто веде рахунки, або рекрутер — на свою вакансію
create or replace function app.can_post_ad(p_vacancy uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_permission('ad_costs.manage')
      or (app.has_permission('ad_costs.read') and exists (
            select 1 from public.vacancies v
            where v.id = p_vacancy and v.deleted_at is null
              and app.vacancy_in_scope('vacancies.manage', v.recruiter_id, v.hiring_manager_id)))
$$;
revoke execute on function app.can_post_ad(uuid) from public, anon;
grant execute on function app.can_post_ad(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Доступ
-- ---------------------------------------------------------------------
insert into public.permissions (code, module, name) values
  ('ad_costs.read',   'analytics', 'Перегляд витрат на пошук і запис публікацій своїх вакансій'),
  ('ad_costs.manage', 'analytics', 'Рахунки за публікації вакансій')
on conflict (code) do nothing;

-- SUPER ADMIN має всі права; захист від зміни його прав на час міграції вимикаємо
alter table public.role_permissions disable trigger trg_role_permissions_guard;
insert into public.role_permissions (role_id, permission_code, scope)
select r.id, p.code, 'all' from public.roles r cross join (values ('ad_costs.read'), ('ad_costs.manage')) p(code)
where r.code in ('super_admin', 'admin')
on conflict do nothing;
alter table public.role_permissions enable trigger trg_role_permissions_guard;
insert into public.role_permissions (role_id, permission_code, scope)
select r.id, 'ad_costs.read', 'all' from public.roles r where r.code = 'recruiter'
on conflict do nothing;

alter table public.ad_invoices enable row level security;
alter table public.ad_publications enable row level security;
grant select, insert, update, delete on public.ad_invoices, public.ad_publications to authenticated;
grant all on public.ad_invoices, public.ad_publications to service_role;

create policy ad_invoices_select on public.ad_invoices for select to authenticated
  using (app.has_permission('ad_costs.read') or app.has_permission('ad_costs.manage'));
create policy ad_invoices_write on public.ad_invoices for all to authenticated
  using (app.has_permission('ad_costs.manage')) with check (app.has_permission('ad_costs.manage'));
create policy ad_invoices_workspace on public.ad_invoices as restrictive for all to authenticated
  using (workspace_id = any ((select app.visible_workspaces())::uuid[])) with check (app.member_of(workspace_id));

create policy ad_publications_select on public.ad_publications for select to authenticated
  using (app.has_permission('ad_costs.read') or app.has_permission('ad_costs.manage'));
create policy ad_publications_insert on public.ad_publications for insert to authenticated
  with check (app.can_post_ad(vacancy_id));
create policy ad_publications_update on public.ad_publications for update to authenticated
  using (app.can_post_ad(vacancy_id)) with check (app.can_post_ad(vacancy_id));
create policy ad_publications_delete on public.ad_publications for delete to authenticated
  using (app.can_post_ad(vacancy_id));
create policy ad_publications_workspace on public.ad_publications as restrictive for all to authenticated
  using (workspace_id = any ((select app.visible_workspaces())::uuid[])) with check (app.member_of(workspace_id));

-- ---------------------------------------------------------------------
-- Меню: «Витрати на пошук» після «Звітів»
-- ---------------------------------------------------------------------
insert into public.menu_items (name, icon, sort_order, target_type, target_ref, required_permission, admin_only)
select 'Витрати на пошук', 'wallet', 15, 'system', 'ad_costs', 'ad_costs.read', false
where not exists (select 1 from public.menu_items where target_ref = 'ad_costs');
update public.menu_items m set sort_order = x.ord
from (values ('templates', 16), ('settings', 17), ('builder', 18)) as x(ref, ord)
where m.target_type = 'system' and m.target_ref = x.ref;
