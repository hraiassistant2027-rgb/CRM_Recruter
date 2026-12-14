-- =====================================================================
-- «Навчання HR/Рекрутмент»: крім заходів — матеріали (дослідження, тренди, кейси, методики,
-- шаблони, чеклісти, інструменти). Нові поля: тип, дата публікації, практична цінність.
-- Після кожного автопошуку — дайджест найцікавіших знахідок з ідеями для впровадження.
-- =====================================================================

alter table public.learning_events
  add column item_type text not null default 'event'
    check (item_type in ('event', 'course', 'research', 'case', 'template', 'tool', 'article')),
  add column published_on date,
  add column value text check (value is null or length(value) <= 1000);
comment on column public.learning_events.item_type is 'event — захід (конференція, вебінар, тренінг); course — курс; research, case, template, tool, article — матеріали.';
comment on column public.learning_events.value is 'Практична цінність для HR-департаменту KAN Development.';

create table public.learning_digests (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null default 'training' check (kind in ('training', 'career')),
  body        text not null check (length(body) between 1 and 8000),
  items       int not null default 0,
  created_at  timestamptz not null default now()
);
comment on table public.learning_digests is 'Дайджест автопошуку: найцікавіші знахідки та ідеї для впровадження.';
create index ix_learning_digests_kind on public.learning_digests (kind, created_at desc);

alter table public.learning_digests enable row level security;
revoke all on public.learning_digests from anon;
grant select on public.learning_digests to authenticated;
grant all on public.learning_digests to service_role;
create policy learning_digests_select on public.learning_digests for select to authenticated using (app.is_active_user());
