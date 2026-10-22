-- Site projects (first: Project Hilal Abad) and their day-by-day ledger.
--
-- Every fact about a project is one dated entry: labour, machinery, fuel,
-- transport, food, other costs, mineral extracted, material dispatched from
-- site, payments made, payments received, and progress notes. Totals (spent,
-- paid, owed, stock on site) are computed from the entries, never typed in.
-- Entries cannot be deleted; a wrong one is voided with a reason, and both
-- the entry and the void are in the audit trail.

create table projects (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references companies(id),
  lease_id      uuid references leases(id),
  name          text not null,
  status        text not null default 'planning' check (status in ('planning','active','paused','closed')),
  director_id   uuid references users(id),
  started_on    date,
  budget        numeric(16,2),
  description   text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger projects_touch before update on projects for each row execute function touch_updated_at();

create table project_entries (
  id            bigserial primary key,
  project_id    uuid not null references projects(id),
  company_id    uuid not null references companies(id),
  entry_date    date not null,
  category      text not null check (category in
                  ('labour','machinery','fuel','transport','food','other_cost',
                   'extraction','dispatch','payment_out','payment_in','note')),
  description   text,
  quantity      numeric(14,3),
  unit          text,
  rate          numeric(14,2),
  amount        numeric(16,2),          -- PKR; for costs and payments
  mineral       text,                   -- for extraction and dispatch
  party         text,                   -- worker / supplier / buyer / vehicle
  document_id   uuid references documents(id),
  voided_at     timestamptz,
  void_reason   text,
  created_by    uuid references users(id),
  created_at    timestamptz not null default now()
);
create index project_entries_project_idx on project_entries(project_id, entry_date desc);

alter table projects        enable row level security;
alter table project_entries enable row level security;
create policy scope on projects        using (app_can_access_company(company_id)) with check (app_can_access_company(company_id));
create policy scope on project_entries using (app_can_access_company(company_id)) with check (app_can_access_company(company_id));

grant select, insert, update on projects to {{APP_ROLE}};
-- No delete, and no editing of what was recorded: the only change the app can
-- make to an entry is to void it, enforced here by a column-level grant.
grant select, insert on project_entries to {{APP_ROLE}};
grant update (voided_at, void_reason) on project_entries to {{APP_ROLE}};
grant usage, select on sequence project_entries_id_seq to {{APP_ROLE}};

do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on projects, project_entries from %I', r);
      execute format('revoke all on sequence project_entries_id_seq from %I', r);
    end if;
  end loop;
end $$;
