-- Погодження статей кошторису (✓ / ✕) — для всіх, хто веде бюджет (budget.manage: адміністратор і суперадміністратор).
-- Погодження витрат у реєстрі, як і раніше, лише з правом budget.approve.
create or replace function app.check_budget_item_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.approval is distinct from coalesce(old.approval, 'pending') then
    if auth.uid() is not null and not app.has_permission('budget.manage') then
      raise exception 'Погоджувати статті кошторису може лише той, хто веде бюджет' using errcode = '42501';
    end if;
    if new.approval <> 'pending' and exists (select 1 from public.budget_estimate_items k where k.parent_id = new.id) then
      raise exception 'Статус статті з підпунктами рахується з її підпунктів' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
