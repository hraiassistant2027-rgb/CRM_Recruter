-- Холодна база: пошук за будь-якими словами — ПІБ, посада, місто, теги/навички, нотатки,
-- назви вакансій, на які кандидат подавався, причина відмови і текст резюме.
-- Кілька слів — мають знайтися всі (у будь-якому з полів); частини слів теж («кошт» → «Кошторисник»).
create or replace function public.cold_base(p_q text default null, p_tag text default null, p_limit int default 200)
returns table (candidate_id uuid, full_name text, current_position text, city text, phone text, tags text[], skills text[],
               last_vacancy text, last_reason text, side text, closed_at timestamptz, in_pool boolean)
language sql stable security invoker set search_path = '' as $$
  with words as (
    select distinct lower(w) as w
    from regexp_split_to_table(coalesce(p_q, ''), '\s+') w
    where length(w) >= 2
  )
  select c.id, c.full_name, c.current_position, c.city, c.phone, c.tags, c.skills,
         last.title, last.reason, last.side, last.closed_at,
         exists (select 1 from public.talent_pool tp where tp.candidate_id = c.id and tp.removed_at is null)
  from public.candidates c
  cross join lateral (
    select v.title, r.name as reason, s.kind as side, a.closed_at
    from public.applications a
    join public.pipeline_stages s on s.id = a.stage_id
    join public.vacancies v on v.id = a.vacancy_id
    left join public.rejection_reasons r on r.id = a.rejection_reason_id
    where a.candidate_id = c.id and a.deleted_at is null and s.kind in ('rejected', 'withdrawn')
    order by a.closed_at desc nulls last limit 1) last
  where c.deleted_at is null
    and not exists (select 1 from public.applications a join public.pipeline_stages s on s.id = a.stage_id
                    where a.candidate_id = c.id and a.deleted_at is null and a.closed_at is null and s.kind in ('open', 'offer'))
    and (p_tag is null or p_tag = any (c.tags))
    and not exists (
      select 1 from words wd
      where lower(concat_ws(' ', c.full_name, c.current_position, c.city, c.email, c.phone, c.summary,
                            array_to_string(c.tags || c.skills, ' '), last.reason, last.title,
                            (select string_agg(v2.title, ' ') from public.applications a2
                               join public.vacancies v2 on v2.id = a2.vacancy_id
                               where a2.candidate_id = c.id and a2.deleted_at is null))) not like '%' || wd.w || '%'
        and not exists (select 1 from public.documents d
                        where d.candidate_id = c.id and d.deleted_at is null
                          and lower(coalesce(d.extracted_text, '')) like '%' || wd.w || '%'))
  order by last.closed_at desc nulls last
  limit least(greatest(p_limit, 1), 500)
$$;
revoke execute on function public.cold_base(text, text, int) from public, anon;
grant execute on function public.cold_base(text, text, int) to authenticated;
