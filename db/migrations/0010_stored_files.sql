-- File storage inside the database, for hosts without a disk (STORAGE_DRIVER=db).
-- Used by the public demo on Vercel. Contents are AES-256-GCM encrypted by the
-- app before they get here, exactly as on disk or in a bucket.
create table stored_files (
  key        text primary key,
  data       bytea not null,
  created_at timestamptz not null default now()
);
grant select, insert on stored_files to {{APP_ROLE}};

do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on stored_files from %I', r);
    end if;
  end loop;
end $$;
