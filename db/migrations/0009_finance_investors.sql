-- Finance: the link to Zirconix, investor accounts, and bank statement checks.
--
-- Zirconix is the book of money. This platform only reads it (see
-- src/server/zirconix.ts) and keeps three things of its own:
--   * which Zirconix project each site project is, and which Zirconix
--     investor each investor account is;
--   * which projects an investor may see (and nothing else);
--   * bank statement balances entered by finance, with the statement file,
--     so they can be compared with the balance Zirconix computes.

-- ── Investor accounts ────────────────────────────────────────────────────────
alter table users drop constraint users_role_check;
alter table users add constraint users_role_check
  check (role in ('ceo','admin','manager','compliance','investor_relations','web_editor','finance','staff','investor'));
alter table users add column zirconix_investor_id uuid;

alter table projects add column zirconix_project_id uuid unique;

create table user_projects (
  user_id    uuid not null references users(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  primary key (user_id, project_id)
);
grant select, insert, delete on user_projects to {{APP_ROLE}};

-- The projects the signed-in investor was given. Security definer so the
-- policies below can read it without granting investors the table itself.
create or replace function app_investor_projects() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array(select project_id from user_projects where user_id = app_user_id()), '{}')
$$;
revoke all on function app_investor_projects() from public;
grant execute on function app_investor_projects() to {{APP_ROLE}};

-- Investors have no company access, so the company policies hide everything
-- from them. These add read access to their own projects only: the project,
-- its non-voided ledger entries, and the mine it works.
create policy investor_read on projects for select
  using (app_role() = 'investor' and id = any (app_investor_projects()));
create policy investor_read on project_entries for select
  using (app_role() = 'investor' and voided_at is null and project_id = any (app_investor_projects()));
create policy investor_read on leases for select
  using (app_role() = 'investor' and id in (select lease_id from projects where id = any (app_investor_projects())));

-- ── Bank statement balances ──────────────────────────────────────────────────
-- Append-only: a wrong entry is corrected by entering the statement again.
create table bank_statements (
  id              bigserial primary key,
  account_id      uuid not null,                 -- Zirconix account id
  account_name    text not null,                 -- as it was named when entered
  statement_date  date not null,
  balance         numeric(18,2) not null,        -- closing balance on the statement
  system_balance  numeric(18,2),                 -- Zirconix's balance for that date, when it was entered
  -- The statement itself, encrypted like every upload. Kept here rather than
  -- in the document vault so only finance and the executives can open it.
  file_key        text,
  file_name       text,
  file_mime       text,
  file_sha256     text,
  note            text,
  recorded_by     uuid references users(id),
  created_at      timestamptz not null default now()
);
create index bank_statements_account_idx on bank_statements(account_id, statement_date desc, id desc);

alter table bank_statements enable row level security;
create policy finance on bank_statements
  using (app_role() in ('ceo','admin','finance','system'))
  with check (app_role() in ('ceo','admin','finance','system'));
grant select, insert on bank_statements to {{APP_ROLE}};
grant usage, select on sequence bank_statements_id_seq to {{APP_ROLE}};

do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on user_projects, bank_statements from %I', r);
      execute format('revoke all on sequence bank_statements_id_seq from %I', r);
      execute format('revoke all on function app_investor_projects() from %I', r);
    end if;
  end loop;
end $$;
