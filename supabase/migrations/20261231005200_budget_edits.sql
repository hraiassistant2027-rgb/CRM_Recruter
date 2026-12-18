-- =====================================================================
-- «Бюджет на підбір», точкові правки:
--   1) обкладинка-фото картки івенту;
--   2) статус погодження статті кошторису (очікує / погоджено / не погоджено);
--   3) джерело «Особисті кошти співробітника» і позначка компенсації;
--   4) документи заходу окремою таблицею (чек, рахунок, договір…), файли витрат — там само;
--   5) історія змін бюджету із загального журналу дій;
--   6) знімок звіту в архіві.
-- =====================================================================

-- 1. Обкладинка івенту: файл у приватному сховищі budget (covers/…), не документ заходу
alter table public.growth_projects
  add column if not exists cover_path text check (cover_path is null or char_length(cover_path) <= 500),
  add column if not exists cover_mime text check (cover_mime is null or cover_mime in ('image/jpeg', 'image/png', 'image/webp'));
comment on column public.growth_projects.cover_path is 'Фото-обкладинка картки івенту в «Бюджеті на підбір» (сховище budget, covers/). Не є документом заходу.';

-- 2. Погодження статей кошторису. План від рішення не змінюється.
alter table public.budget_estimate_items
  add column if not exists approval text not null default 'pending' check (approval in ('pending', 'approved', 'rejected'));
comment on column public.budget_estimate_items.approval is 'Погодження статті (лише для кінцевих статей): pending — очікує, approved — погоджено, rejected — не погоджено.';

create or replace function app.check_budget_item_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.approval is distinct from coalesce(old.approval, 'pending') then
    if auth.uid() is not null and not app.has_permission('budget.approve') then
      raise exception 'Погоджувати статті кошторису може лише керівник з правом погодження' using errcode = '42501';
    end if;
    if new.approval <> 'pending' and exists (select 1 from public.budget_estimate_items k where k.parent_id = new.id) then
      raise exception 'Статус статті з підпунктами рахується з її підпунктів' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_budget_item_approval on public.budget_estimate_items;
create trigger trg_budget_item_approval before insert or update on public.budget_estimate_items
  for each row execute function app.check_budget_item_approval();

-- 3. Особисті кошти співробітника: входять у факт, створюють зобов'язання компенсації.
--    Після компенсації з отриманих коштів витрата входить у «Використано» (лише один раз).
alter table public.budget_expenses drop constraint if exists budget_expenses_funding_source_check;
alter table public.budget_expenses
  add constraint budget_expenses_funding_source_check check (funding_source in ('direct', 'received', 'personal')),
  add column if not exists compensated_at date,
  add column if not exists compensated_by uuid references public.profiles(id) on delete set null;
comment on column public.budget_expenses.compensated_at is 'Для особистих коштів: дата компенсації співробітнику з отриманих коштів.';

create or replace function app.check_budget_compensation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.funding_source <> 'personal' then
    new.compensated_at := null;
    new.compensated_by := null;
  elsif new.compensated_at is distinct from old.compensated_at then
    new.compensated_by := case when new.compensated_at is null then null else auth.uid() end;
  end if;
  return new;
end $$;
drop trigger if exists trg_budget_expense_compensation on public.budget_expenses;
create trigger trg_budget_expense_compensation before update on public.budget_expenses
  for each row execute function app.check_budget_compensation();

-- 4. Документи бюджету: один запис — один файл. Видно і в заході, і в «Чеках та документах».
create table if not exists public.budget_documents (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null default app.current_workspace() references public.workspaces(id),
  project_id       uuid references public.growth_projects(id) on delete set null,
  estimate_item_id uuid references public.budget_estimate_items(id) on delete set null,
  expense_id       uuid references public.budget_expenses(id) on delete set null,
  title            text not null check (length(trim(title)) between 1 and 300),
  doc_type         text not null default 'other' check (doc_type in ('receipt', 'invoice', 'contract', 'act', 'estimate', 'payment', 'approval', 'other')),
  doc_date         date,
  comment          text check (comment is null or length(comment) <= 1000),
  file_path        text not null check (length(file_path) <= 500),
  file_name        text not null check (length(file_name) <= 300),
  file_size        int check (file_size is null or file_size between 0 and 26214400),
  mime_type        text check (mime_type is null or length(mime_type) <= 200),
  created_by       uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
comment on table public.budget_documents is 'Документи бюджету: чеки, рахунки, договори, акти… Прив''язка до заходу, статті кошторису і витрати. Файл чека витрати — теж тут (той самий файл).';
create index if not exists ix_budget_documents_ws on public.budget_documents (workspace_id, created_at desc);
create index if not exists ix_budget_documents_project on public.budget_documents (project_id) where project_id is not null;
create index if not exists ix_budget_documents_expense on public.budget_documents (expense_id) where expense_id is not null;
drop trigger if exists trg_budget_documents_updated on public.budget_documents;
create trigger trg_budget_documents_updated before update on public.budget_documents
  for each row execute function app.set_updated_at();

alter table public.budget_documents enable row level security;
grant select, insert, update, delete on public.budget_documents to authenticated;
grant all on public.budget_documents to service_role;
drop policy if exists budget_documents_manage on public.budget_documents;
create policy budget_documents_manage on public.budget_documents for all to authenticated
  using (app.has_permission('budget.manage')) with check (app.has_permission('budget.manage'));
drop policy if exists budget_documents_workspace on public.budget_documents;
create policy budget_documents_workspace on public.budget_documents as restrictive for all to authenticated
  using (workspace_id = any ((select app.visible_workspaces())::uuid[])) with check (app.member_of(workspace_id));

-- Узгодженість: витрата і стаття мають належати тому самому заходу, що й документ
create or replace function app.check_budget_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_project uuid;
  v_ws uuid;
begin
  if tg_op = 'UPDATE' and new.workspace_id is distinct from old.workspace_id then
    raise exception 'Простір запису змінювати не можна' using errcode = 'check_violation';
  end if;
  if new.expense_id is not null then
    select project_id, workspace_id into v_project, v_ws from public.budget_expenses where id = new.expense_id;
    if v_ws is distinct from new.workspace_id then
      raise exception 'Витрата з іншого простору' using errcode = 'check_violation';
    end if;
    if new.project_id is null then
      new.project_id := v_project;
    elsif v_project is distinct from new.project_id then
      raise exception 'Витрата належить іншому заходу' using errcode = 'check_violation';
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
  new.title := trim(new.title);
  return new;
end $$;
drop trigger if exists trg_budget_documents_check on public.budget_documents;
create trigger trg_budget_documents_check before insert or update on public.budget_documents
  for each row execute function app.check_budget_document();

-- Файл, доданий у картці витрати, — це той самий документ: тримаємо запис документа синхронно
create or replace function app.sync_budget_expense_document() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    if old.file_path is not null and new.file_path is distinct from old.file_path then
      delete from public.budget_documents where expense_id = old.id and file_path = old.file_path;
    end if;
    if new.project_id is distinct from old.project_id then
      update public.budget_documents set project_id = new.project_id,
             estimate_item_id = case when file_path = new.file_path then new.estimate_item_id else null end
       where expense_id = new.id;
    elsif new.estimate_item_id is distinct from old.estimate_item_id and new.file_path is not null then
      update public.budget_documents set estimate_item_id = new.estimate_item_id
       where expense_id = new.id and file_path = new.file_path;
    end if;
  end if;
  if new.file_path is not null and (tg_op = 'INSERT' or new.file_path is distinct from old.file_path) then
    insert into public.budget_documents (workspace_id, project_id, estimate_item_id, expense_id, title, doc_type, doc_date,
                                         file_path, file_name, file_size, mime_type, created_by)
    values (new.workspace_id, new.project_id, new.estimate_item_id, new.id, left(new.title, 300),
            case when new.number is not null then 'invoice' else 'receipt' end, new.expense_date,
            new.file_path, coalesce(new.file_name, 'file'), new.file_size, new.mime_type, auth.uid());
  end if;
  return null;
end $$;
drop trigger if exists trg_budget_expense_document on public.budget_expenses;
create trigger trg_budget_expense_document after insert or update of file_path, project_id, estimate_item_id on public.budget_expenses
  for each row execute function app.sync_budget_expense_document();

-- Перед видаленням витрати прибираємо запис її власного файлу (інші документи лишаються в заході)
create or replace function app.drop_budget_expense_document() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.file_path is not null then
    delete from public.budget_documents where expense_id = old.id and file_path = old.file_path;
  end if;
  return old;
end $$;
drop trigger if exists trg_budget_expense_document_drop on public.budget_expenses;
create trigger trg_budget_expense_document_drop before delete on public.budget_expenses
  for each row execute function app.drop_budget_expense_document();

-- Видалили документ, який був файлом витрати, — у витрати файлу більше немає
create or replace function app.unlink_budget_document_file() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  if old.expense_id is not null then
    update public.budget_expenses set file_path = null, file_name = null, file_size = null, mime_type = null
     where id = old.expense_id and file_path = old.file_path;
  end if;
  return null;
end $$;
drop trigger if exists trg_budget_document_unlink on public.budget_documents;
create trigger trg_budget_document_unlink after delete on public.budget_documents
  for each row execute function app.unlink_budget_document_file();

-- Наявні чеки витрат стають документами (той самий файл у сховищі)
insert into public.budget_documents (workspace_id, project_id, estimate_item_id, expense_id, title, doc_type, doc_date,
                                     file_path, file_name, file_size, mime_type, created_by, created_at)
select e.workspace_id, e.project_id, e.estimate_item_id, e.id, left(e.title, 300),
       case when e.number is not null then 'invoice' else 'receipt' end, e.expense_date,
       e.file_path, coalesce(e.file_name, 'file'), e.file_size, e.mime_type, e.created_by, e.updated_at
  from public.budget_expenses e
 where e.file_path is not null
   and not exists (select 1 from public.budget_documents d where d.expense_id = e.id and d.file_path = e.file_path);

-- 5. Історія: зміни бюджетних таблиць пишемо в загальний журнал дій
do $$
declare t text;
begin
  foreach t in array array['budget_expenses', 'budget_funding', 'budget_estimate_items', 'budget_documents', 'budget_recurring', 'growth_projects'] loop
    execute format('drop trigger if exists trg_%1$s_audit on public.%1$I', t);
    execute format('create trigger trg_%1$s_audit after insert or update or delete on public.%1$I
                      for each row execute function app.audit_row()', t);
  end loop;
end $$;

-- Історія фінансового кабінету заходу для тих, хто веде бюджет (сам журнал читає лише аудитор)
create or replace function public.budget_project_history(p_project uuid, p_limit int default 300)
returns table (at timestamptz, actor_id uuid, action text, entity text, entity_id text, before jsonb, after jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_permission('budget.manage') then
    raise exception 'Немає доступу' using errcode = 'insufficient_privilege';
  end if;
  return query
    select l.at, l.actor_id, l.action, l.entity, l.entity_id, l.before, l.after
      from public.audit_log l
     where (l.entity in ('budget_expenses', 'budget_funding', 'budget_estimate_items', 'budget_documents')
            and (l.after ->> 'project_id' = p_project::text or l.before ->> 'project_id' = p_project::text)
            and coalesce(l.after ->> 'workspace_id', l.before ->> 'workspace_id', '') in
                (select w::text from unnest((select app.visible_workspaces())::uuid[]) w union all select ''))
        or (l.entity = 'growth_projects' and l.entity_id = p_project::text)
     order by l.at desc
     limit least(greatest(p_limit, 1), 1000);
end $$;
revoke execute on function public.budget_project_history(uuid, int) from public, anon;
grant execute on function public.budget_project_history(uuid, int) to authenticated;

-- 6. Архів звітів: знімок звіту на момент збереження (щоб архівна версія не змінювалась)
alter table public.budget_reports
  add column if not exists snapshot text check (snapshot is null or length(snapshot) <= 2000000);
comment on column public.budget_reports.snapshot is 'HTML звіту на момент збереження в архів.';
