-- Повна копія даних усередині бази: схема backup_20261217 (не доступна через API сайту).
-- Нічого не змінює в робочих таблицях. Повторний запуск нічого не перезаписує.
do $$
declare r record; n1 bigint; n2 bigint;
begin
  if exists (select 1 from pg_namespace where nspname='backup_20261217') then
    raise notice 'BACKUP_EXISTS'; return;
  end if;
  create schema backup_20261217;
  revoke all on schema backup_20261217 from public;
  for r in select table_schema sch, table_name tbl from information_schema.tables
           where table_schema in ('public','app') and table_type='BASE TABLE' loop
    execute format('create table backup_20261217.%I as table %I.%I', r.sch||'__'||r.tbl, r.sch, r.tbl);
  end loop;
  if to_regclass('storage.objects') is not null then
    execute 'create table backup_20261217.storage__objects as select * from storage.objects';
  end if;
  create table backup_20261217._meta as select now() as made_at, current_user as made_by;
end $$;
do $$ begin execute (select 'revoke all on all tables in schema backup_20261217 from ' ||
  string_agg(quote_ident(rolname), ',') from pg_roles where rolname in ('anon','authenticated','service_role')); exception when others then null; end $$;
select 'BACKUP '||count(*)||' tables, '||(select made_at from backup_20261217._meta) from information_schema.tables where table_schema='backup_20261217';
do $$
declare r record; a bigint; b bigint; bad int := 0;
begin
  for r in select table_schema sch, table_name tbl from information_schema.tables
           where table_schema in ('public','app') and table_type='BASE TABLE' loop
    execute format('select count(*) from %I.%I', r.sch, r.tbl) into a;
    execute format('select count(*) from backup_20261217.%I', r.sch||'__'||r.tbl) into b;
    if a <> b then bad := bad + 1; raise notice 'MISMATCH %.% live=% backup=%', r.sch, r.tbl, a, b; end if;
  end loop;
  raise notice 'BACKUP_CHECK mismatches=%', bad;
end $$;
