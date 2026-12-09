-- =====================================================================
-- Голосовий асистент: пам'ять під кожного рекрутера.
-- phrase — фраза, яку асистент уже виконував (вивчена команда: фраза → дії);
-- alias  — «словничок» рекрутера: «закупівельник» = вакансія «Менеджер з закупівель».
-- Пам'ять бачить і змінює лише її власник (навіть адміністратори не бачать чужої).
-- Дані кандидатів тут не копіюються: лише посилання, і права на них перевіряє RLS під час виконання.
-- =====================================================================
create table public.assistant_memory (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind          text not null check (kind in ('phrase', 'alias')),
  phrase        text not null check (length(trim(phrase)) between 1 and 300),
  meaning       text not null default '' check (length(meaning) <= 500),
  plan          jsonb check (plan is null or jsonb_typeof(plan) = 'array'),
  uses          int not null default 1 check (uses >= 0),
  last_used_at  timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  unique (owner_id, kind, phrase)
);
comment on table public.assistant_memory is 'Пам''ять голосового асистента: вивчені фрази і словничок рекрутера (видно лише власнику).';
create index ix_assistant_memory_owner on public.assistant_memory (owner_id, kind, uses desc, last_used_at desc);

alter table public.assistant_memory enable row level security;
revoke all on public.assistant_memory from anon;
grant select, insert, update, delete on public.assistant_memory to authenticated;
grant all on public.assistant_memory to service_role;

create policy assistant_memory_own on public.assistant_memory for all to authenticated
  using (owner_id = auth.uid() and app.is_active_user())
  with check (owner_id = auth.uid() and app.is_active_user());

-- Запам'ятати фразу або слово: повтор лише збільшує лічильник. Зберігаємо до 400 записів на людину —
-- найрідше і найдавніше вживані забуваються першими.
create or replace function public.assistant_remember(p_kind text, p_phrase text, p_meaning text, p_plan jsonb)
returns void language plpgsql volatile security invoker set search_path = '' as $$
begin
  insert into public.assistant_memory (kind, phrase, meaning, plan)
  values (p_kind, left(trim(p_phrase), 300), left(coalesce(p_meaning, ''), 500), p_plan)
  on conflict (owner_id, kind, phrase) do update
    set uses = public.assistant_memory.uses + 1,
        last_used_at = now(),
        meaning = case when excluded.meaning <> '' then excluded.meaning else public.assistant_memory.meaning end,
        plan = coalesce(excluded.plan, public.assistant_memory.plan);
  delete from public.assistant_memory m
  where m.owner_id = auth.uid() and m.id in (
    select x.id from public.assistant_memory x
    where x.owner_id = auth.uid()
    order by x.uses desc, x.last_used_at desc
    offset 400);
end $$;
revoke execute on function public.assistant_remember(text, text, text, jsonb) from public, anon;
grant execute on function public.assistant_remember(text, text, text, jsonb) to authenticated;
