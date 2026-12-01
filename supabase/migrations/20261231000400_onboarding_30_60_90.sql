-- Онбординг (колишня «Адаптація»): три анкети — через 30, 60 і 90 днів після виходу на роботу
alter table public.adaptation_surveys drop constraint adaptation_surveys_round_check;
alter table public.adaptation_surveys add constraint adaptation_surveys_round_check check (round in (1, 2, 3));
alter table public.adaptation_questions drop constraint adaptation_questions_round_check;
alter table public.adaptation_questions add constraint adaptation_questions_round_check check (round in (0, 1, 2, 3));
comment on table public.adaptation_surveys is 'Анкети онбордингу: round 1 — 30 днів, 2 — 60 днів, 3 — 90 днів після виходу.';

create or replace function app.schedule_adaptation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid;
begin
  if new.hired_at is not null and (tg_op = 'INSERT' or old.hired_at is null) then
    select workspace_id into v_ws from public.vacancies where id = new.vacancy_id;
    insert into public.adaptation_surveys (workspace_id, application_id, candidate_id, round, due_on)
    select v_ws, new.id, new.candidate_id, r, (new.hired_at at time zone 'Europe/Kyiv')::date + r * 30
    from generate_series(1, 3) r
    on conflict (application_id, round) do nothing;
  elsif new.hired_at is null and old.hired_at is not null then
    update public.adaptation_surveys set status = 'cancelled' where application_id = new.id and status in ('pending', 'sent');
  end if;
  return new;
end $$;

-- Ще не надіслані анкети — на нові строки 30 / 60 днів
update public.adaptation_surveys s
set due_on = (a.hired_at at time zone 'Europe/Kyiv')::date + s.round * 30
from public.applications a
where a.id = s.application_id and a.hired_at is not null and s.status = 'pending';

-- Анкета 90 днів для тих, хто вийшов на роботу за останні 90 днів
insert into public.adaptation_surveys (workspace_id, application_id, candidate_id, round, due_on)
select v.workspace_id, a.id, a.candidate_id, 3, (a.hired_at at time zone 'Europe/Kyiv')::date + 90
from public.applications a
join public.vacancies v on v.id = a.vacancy_id
where a.hired_at is not null and a.deleted_at is null and a.hired_at > now() - interval '90 days'
on conflict (application_id, round) do nothing;

-- Питання лише для анкети 90 днів
insert into public.adaptation_questions (workspace_id, round, sort_order, text, kind, options)
select w.id, 3, 7, 'Чи вдалося вам повністю влитися в роботу і колектив?', 'choice', '{"Так, повністю","Здебільшого так","Ще ні","Ні"}'
from public.workspaces w
where not exists (select 1 from public.adaptation_questions q where q.workspace_id = w.id and q.round = 3);

update public.menu_items set name = 'Онбординг' where target_ref = 'adaptation';
