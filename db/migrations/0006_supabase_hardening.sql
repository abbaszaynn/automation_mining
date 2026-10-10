-- Hosted Postgres (Supabase) compatibility and lockdown. Harmless on a plain
-- Postgres server, so it runs everywhere.

-- 1. Supabase installs pgcrypto in the "extensions" schema, not "public". The
--    audit functions are SECURITY DEFINER with a pinned search_path, so they
--    must be told where digest() lives. A missing schema in the path is ignored.
alter function audit_append(uuid, text, text, text, text, uuid, text, jsonb) set search_path = public, extensions;
alter function audit_verify() set search_path = public, extensions;

-- 2. Postgres lets EVERY role execute new functions by default. Ours include
--    SECURITY DEFINER ones (audit_append, enqueue_notification), so only the
--    application role may call them.
revoke execute on all functions in schema public from public;
grant execute on all functions in schema public to {{APP_ROLE}};
alter default privileges in schema public revoke execute on functions from public;

-- 3. Supabase's Data API (PostgREST / GraphQL) logs visitors in as "anon" or
--    "authenticated", and Supabase grants those roles full access to every new
--    table in "public" — including users, sessions and api_keys. This app never
--    uses the Data API: it connects as {{APP_ROLE}} only. Take all of it away.
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema public from %I', r);
      execute format('revoke all on all sequences in schema public from %I', r);
      execute format('revoke all on all functions in schema public from %I', r);
      execute format('revoke all on schema public from %I', r);
      execute format('alter default privileges in schema public revoke all on tables from %I', r);
      execute format('alter default privileges in schema public revoke all on sequences from %I', r);
      execute format('alter default privileges in schema public revoke all on functions from %I', r);
    end if;
  end loop;
end $$;

-- 4. Nobody but the owner and the application role needs the schema at all.
--    (May be refused where the migrating role does not own "public"; the
--    table and function revokes above are what matter.)
do $$
begin
  revoke all on schema public from public;
  grant usage on schema public to {{APP_ROLE}};
exception when insufficient_privilege then
  raise notice 'schema public: could not revoke PUBLIC access (not owner); skipped';
end $$;

-- 5. Supabase keeps extension functions in "extensions"; let the app reach them.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'extensions') then
    grant usage on schema extensions to {{APP_ROLE}};
  end if;
end $$;
