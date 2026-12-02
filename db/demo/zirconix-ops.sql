-- Sample Zirconix for demos: tables with the same columns as Zirconix's
-- read-only ops.* views (see the Zirconix repo, migration 0026). Filled with
-- made-up figures by scripts/zirconix-demo.ts. Never applied to a real install.
create schema if not exists ops;
create table if not exists ops.accounts (id uuid primary key, name text, kind text, bank_label text, is_active boolean,
  deposited numeric(18,2), transferred_out numeric(18,2), balance numeric(18,2));
create table if not exists ops.projects (id uuid primary key, code text, name text, status text, ops_project_id uuid);
create table if not exists ops.investors (id uuid primary key, name text, email text, phone text);
create table if not exists ops.commitments (investor_id uuid, project_id uuid, committed_amount numeric(18,2), agreement_date date, share_percent numeric(6,3));
create table if not exists ops.deposits (id uuid primary key default gen_random_uuid(), deposit_date date, amount numeric(18,2), account_id uuid, account_name text,
  source_type text, source_name text, investor_id uuid, project_id uuid, created_at timestamptz default now());
create table if not exists ops.transfers (id uuid primary key default gen_random_uuid(), transfer_date date, amount numeric(18,2), account_id uuid,
  project_id uuid, status text, created_at timestamptz default now());
create table if not exists ops.project_spending (project_id uuid, id uuid primary key default gen_random_uuid(), spent_on date, category text, payee text,
  amount numeric(18,2), receipt_count int, spent_by text, created_at timestamptz default now());
create table if not exists ops.project_finance (project_id uuid primary key, code text, name text, status text, ops_project_id uuid,
  invested numeric(18,2), committed numeric(18,2), transferred numeric(18,2), spent numeric(18,2));
