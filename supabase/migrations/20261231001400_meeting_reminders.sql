-- =====================================================================
-- Нагадування про зустрічі, співбесіди й дзвінки поверх усіх екранів CRM.
-- Нагадування бачать відповідальні: організатор, рекрутер кандидата та учасники з CRM.
-- Тут — лише відповідь кожного користувача на нагадування («Зрозуміло» / «Нагадати пізніше»).
-- starts_at — час зустрічі, на який відповіли: якщо зустріч перенесли, нагадування спрацює знову.
-- =====================================================================
create table public.interview_reminders (
  user_id       uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  interview_id  uuid not null references public.interviews(id) on delete cascade,
  starts_at     timestamptz not null,
  snooze_until  timestamptz,           -- нагадати ще раз о цій порі
  dismissed_at  timestamptz,           -- «Зрозуміло» — більше не показувати
  updated_at    timestamptz not null default now(),
  primary key (user_id, interview_id)
);
comment on table public.interview_reminders is 'Відповіді користувача на нагадування про зустрічі (видно лише йому).';

create trigger trg_interview_reminders_updated before update on public.interview_reminders
  for each row execute function app.set_updated_at();

alter table public.interview_reminders enable row level security;
grant select, insert, update, delete on public.interview_reminders to authenticated;
grant all on public.interview_reminders to service_role;

create policy interview_reminders_own on public.interview_reminders for all to authenticated
  using (user_id = auth.uid() and app.is_active_user())
  with check (user_id = auth.uid() and app.is_active_user() and app.can_read_interview(interview_id));
