-- Поліграф у блоці «Кандидати на оформлення»: такий самий статус, як для документів
alter table public.applications
  add column hr_polygraph_status text not null default 'pending' check (hr_polygraph_status in ('pending', 'passed', 'not_needed'));
comment on column public.applications.hr_polygraph_status is 'Поліграф: pending — очікую, passed — пройдено, not_needed — непотрібно.';

-- Хто вже пройшов поліграф у календарі — одразу «пройдено»
update public.applications a set hr_polygraph_status = 'passed'
where exists (select 1 from public.interviews i where i.application_id = a.id and i.kind = 'polygraph' and i.status = 'done');

