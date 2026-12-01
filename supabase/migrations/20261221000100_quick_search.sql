-- Швидкий пошук (Ctrl+K): кандидати, вакансії, навички. Права і простір — як у користувача.
create or replace function public.quick_search(p_q text)
returns jsonb language sql stable security invoker set search_path = '' as $$
with q as (select '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%' as pat,
                  regexp_replace(trim(p_q), '[^0-9+]', '', 'g') as digits)
select jsonb_build_object(
  'candidates', coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object('id', c.id, 'name', c.full_name, 'position', c.current_position, 'city', c.city, 'phone', c.phone) as x
      from public.candidates c, q
      where c.deleted_at is null and (
        c.full_name ilike q.pat or c.email ilike q.pat or c.current_position ilike q.pat
        or (length(q.digits) >= 5 and regexp_replace(coalesce(c.phone, ''), '[^0-9+]', '', 'g') like '%' || q.digits || '%')
        or exists (select 1 from unnest(c.skills) s where s ilike q.pat))
      order by (c.full_name ilike q.pat) desc, c.updated_at desc
      limit 8) t), '[]'),
  'vacancies', coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object('id', v.id, 'title', v.title, 'status', v.status) as x
      from public.vacancies v, q
      where v.deleted_at is null and v.title ilike q.pat
      order by (v.status in ('open', 'on_hold')) desc, v.opened_at desc
      limit 6) t), '[]'),
  'skills', coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object('skill', s, 'count', count(*)) as x
      from public.candidates c, unnest(c.skills) s, q
      where c.deleted_at is null and s ilike q.pat
      group by s order by count(*) desc limit 5) t), '[]')
)
where length(trim(coalesce(p_q, ''))) >= 2;
$$;
revoke execute on function public.quick_search(text) from public, anon;
grant execute on function public.quick_search(text) to authenticated;
