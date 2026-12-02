-- PUBLIC DEMO DATABASE ONLY. Never apply this to a real install: it lets the
-- application role erase every table.
--
-- demo_reset() empties all tables (except the migration log) so the nightly
-- reset (/api/demo/reset) can load the demo data again. Apply after the
-- migrations and db/demo/zirconix-ops.sql, replacing {{APP_ROLE}}.
create or replace function demo_reset() returns void
language plpgsql security definer set search_path = public as $$
declare
  tables text;
begin
  select string_agg(format('%I.%I', schemaname, tablename), ', ') into tables
  from pg_tables where schemaname in ('public', 'ops') and tablename <> '_migrations';
  execute 'truncate ' || tables || ' restart identity cascade';
end $$;
revoke all on function demo_reset() from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function demo_reset() from %I', r);
    end if;
  end loop;
end $$;
grant execute on function demo_reset() to {{APP_ROLE}};

-- The sample Zirconix tables: the reset refills them; the Finance page reads them.
grant usage on schema ops to {{APP_ROLE}};
grant select, insert on all tables in schema ops to {{APP_ROLE}};
