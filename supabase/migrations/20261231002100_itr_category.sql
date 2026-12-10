-- =====================================================================
-- Третя категорія вакансій і кандидатів: «ІТР» (itr) — інженерно-технічні працівники.
-- 1) Дозволяємо значення itr у вакансіях, кандидатах, шаблонах етапів і полях картки.
-- 2) Шаблон етапів для ІТР — як в офісних (без медогляду); його можна змінити
--    в Налаштування → Воронка → шаблон «ІТР».
-- Нічого не видаляється і наявні вакансії не змінюються.
-- =====================================================================

do $$
declare
  r record;
begin
  -- прибираємо старі перевірки «лише worker / office» на колонці category
  for r in
    select c.conrelid::regclass as tbl, c.conname
    from pg_constraint c
    where c.contype = 'c'
      and c.conrelid in ('public.vacancies'::regclass, 'public.candidates'::regclass,
                         'public.category_hidden_stages'::regclass, 'public.fields'::regclass)
      and pg_get_constraintdef(c.oid) like '%category%'
      and pg_get_constraintdef(c.oid) like '%worker%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

alter table public.vacancies
  add constraint vacancies_category_check check (category in ('worker', 'office', 'itr'));
alter table public.candidates
  add constraint candidates_category_check check (category in ('worker', 'office', 'itr'));
alter table public.category_hidden_stages
  add constraint category_hidden_stages_category_check check (category in ('worker', 'office', 'itr'));
alter table public.fields
  add constraint fields_category_check check (category in ('worker', 'office', 'itr'));

comment on column public.vacancies.category is 'Категорія: worker — робочі спеціальності, office — офісні, itr — ІТР (інженерно-технічні працівники).';
comment on column public.candidates.category is 'Категорія кандидата (робочий / офісний / ІТР). Якщо не задана — береться з першої вакансії.';

create or replace function public.builder_set_field_category(p_id uuid, p_category text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_permission('builder.edit') then
    raise exception 'Немає права працювати в конструкторі' using errcode = 'insufficient_privilege';
  end if;
  if p_category is not null and p_category not in ('worker', 'office', 'itr') then
    raise exception 'Невідома категорія' using errcode = '22023';
  end if;
  update public.fields set category = p_category where id = p_id and not is_system;
  if not found then
    raise exception 'Поле не знайдено' using errcode = 'P0002';
  end if;
end $$;

-- Шаблон етапів ІТР = поточний шаблон офісних
insert into public.category_hidden_stages (category, stage_id)
select 'itr', stage_id from public.category_hidden_stages where category = 'office'
on conflict do nothing;

comment on function public.analytics_report is 'Аналітика рекрутингу за період; p_category — робочі (worker) / офісні (office) / ІТР (itr).';
