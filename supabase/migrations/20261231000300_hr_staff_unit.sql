-- ШЕ (штатна одиниця) у блоці «Кандидати на оформлення»: перемикач активна / неактивна
alter table public.applications
  add column hr_staff_unit_status text not null default 'inactive' check (hr_staff_unit_status in ('active', 'inactive'));
comment on column public.applications.hr_staff_unit_status is 'ШЕ (штатна одиниця) під кандидата: active — активна, inactive — неактивна.';
