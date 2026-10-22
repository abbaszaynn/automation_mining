-- Where each mine stands in the licensing process, and its history.
--
-- The Gilgit-Baltistan exploration-licence process, in order:
--   documents  application, geological report and documents submitted
--   survey     topography map by the Mines Department surveyor
--   committee  Mines Committee approval
--   epa_noc    NOC from the Environmental Protection Agency
--   agreement  mineral agreement signed with the Mines Department
--   el_fee     exploration-licence fee deposited
--   granted    licence granted
-- `stage` is the step being worked on now; every earlier step is done.

alter table leases
  add column stage text check (stage in ('documents','survey','committee','epa_noc','agreement','el_fee','granted')),
  add column next_step text,
  add column next_step_due date,
  add column stage_updated_at timestamptz;

create table lease_stage_events (
  id          bigserial primary key,
  lease_id    uuid not null references leases(id) on delete cascade,
  company_id  uuid not null references companies(id),
  stage       text not null,
  note        text,
  actor_id    uuid references users(id),
  at          timestamptz not null default now()
);
create index lease_stage_events_lease_idx on lease_stage_events(lease_id, at desc);

alter table lease_stage_events enable row level security;
create policy scope on lease_stage_events using (app_can_access_company(company_id)) with check (app_can_access_company(company_id));

-- History is append-only for the application.
grant select, insert on lease_stage_events to {{APP_ROLE}};
grant usage, select on sequence lease_stage_events_id_seq to {{APP_ROLE}};

-- Supabase's API roles get nothing here either (see 0006).
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on lease_stage_events from %I', r);
      execute format('revoke all on sequence lease_stage_events_id_seq from %I', r);
    end if;
  end loop;
end $$;
