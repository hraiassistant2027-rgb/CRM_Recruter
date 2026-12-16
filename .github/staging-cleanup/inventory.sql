-- Лише читання: кількість рядків по таблицях і по просторах. Без персональних даних.
\pset footer off
select 'WS ' || coalesce(name,'?') || ' = ' || id from public.workspaces order by name;
do $$
declare r record; n bigint; s text; has_ws boolean;
begin
  create temp table _inv(line text) on commit preserve rows;
  for r in select table_schema sch, table_name tbl from information_schema.tables
           where table_schema in ('public','app') and table_type='BASE TABLE' order by 1,2 loop
    execute format('select count(*) from %I.%I', r.sch, r.tbl) into n;
    select exists(select 1 from information_schema.columns where table_schema=r.sch and table_name=r.tbl and column_name='workspace_id') into has_ws;
    s := '';
    if has_ws and n > 0 then
      execute format($q$select string_agg(coalesce(left(w.name,12),'null')||':'||c, ' ') from
        (select workspace_id, count(*) c from %I.%I group by 1) x left join public.workspaces w on w.id=x.workspace_id$q$, r.sch, r.tbl) into s;
    end if;
    if n > 0 then insert into _inv values (r.sch||'.'||r.tbl||'='||n||case when s<>'' then ' ('||s||')' else '' end); end if;
  end loop;
end $$;
select line from _inv order by 1;

select 'ENTITY '||e.code||' «'||e.name||'» records='||count(r.id) from public.entities e left join public.records r on r.entity_id=e.id group by e.code,e.name order by 1;
do $$ begin
  if to_regclass('storage.objects') is not null then
    insert into _inv select 'STORAGE '||bucket_id||'/'||split_part(name,'/',1)||' files='||count(*)||' MB='||round(sum(coalesce((metadata->>'size')::bigint,0))/1048576.0,1)
      from storage.objects group by bucket_id, split_part(name,'/',1);
  end if; end $$;
select line from _inv where line like 'STORAGE %' order by 1;
select 'AUDIT entity='||coalesce(entity,'-')||' n='||count(*) from public.audit_log group by entity order by 1;
select 'EVENTS entity='||coalesce(entity,'-')||' n='||count(*) from public.events group by entity order by 1;
select 'NOTIF kind='||coalesce(kind,'-')||' n='||count(*) from public.notifications group by kind order by 1;
select 'STUDENTS linked_to_candidate='||count(*) from public.students where candidate_id is not null;
select 'EMAIL without_candidate='||count(*) from public.email_messages where candidate_id is null;
select 'ADINV with_legal_entity='||count(*) from public.ad_invoices where legal_entity_id is not null;
select 'BACKUP_SCHEMAS '||coalesce(string_agg(nspname,','),'none') from pg_namespace where nspname like 'backup_%';
