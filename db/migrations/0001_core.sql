-- ─────────────────────────────────────────────────────────────────────────────
-- Durr & Zircon Operations Platform — core schema
--
-- Runs as the schema OWNER. The web app and worker connect as {{APP_ROLE}},
-- which owns nothing and does not have BYPASSRLS, so every row-level policy
-- below applies to them. That is the whole point: company and role scoping
-- is enforced by the database, not only by application code.
--
-- Request context is passed per transaction with set_config(..., true):
--   app.user_id       uuid of the signed-in user ('' for public / system)
--   app.role          ceo | admin | manager | compliance | investor_relations
--                     | web_editor | finance | staff | system
--   app.all_companies 'on' when the user may see every group company
--   app.company_ids   comma-separated company uuids otherwise
-- ─────────────────────────────────────────────────────────────────────────────

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ── Context helpers ──────────────────────────────────────────────────────────

create or replace function app_role() returns text
language sql stable as $$ select coalesce(nullif(current_setting('app.role', true), ''), 'anonymous') $$;

create or replace function app_user_id() returns uuid
language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create or replace function app_is_system() returns boolean
language sql stable as $$ select app_role() = 'system' $$;

create or replace function app_is_exec() returns boolean
language sql stable as $$ select app_role() in ('ceo', 'admin', 'system') $$;

-- True when the current context may touch rows of company `cid`.
-- A NULL company means a group-level record, visible to any signed-in user;
-- permission checks in the app decide what they may do with it.
create or replace function app_can_access_company(cid uuid) returns boolean
language sql stable as $$
  select app_is_system()
      or current_setting('app.all_companies', true) = 'on'
      or (cid is null and app_user_id() is not null)
      or cid = any (string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[])
$$;

-- array_to_string is only STABLE, which generated columns refuse. Joining
-- text with a fixed separator is genuinely immutable, so wrap it.
create or replace function tags_text(text[]) returns text
language sql immutable parallel safe as $$ select array_to_string($1, ' ') $$;

create or replace function touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

-- ── Organisation ─────────────────────────────────────────────────────────────

create table companies (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique,
  name          text not null,
  legal_name    text not null,
  kind          text not null default 'subsidiary' check (kind in ('parent', 'subsidiary', 'jv')),
  parent_id     uuid references companies(id),
  secp_cuin     text,
  ntn           text,
  base_currency text not null default 'PKR',
  country       text not null default 'PK',
  address       text,
  created_at    timestamptz not null default now()
);

create table departments (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid references companies(id),
  name       text not null,
  head_id    uuid,
  created_at timestamptz not null default now()
);

create table users (
  id                uuid primary key default gen_random_uuid(),
  email             text not null unique,
  name              text not null,
  title             text,
  phone             text,
  role              text not null check (role in ('ceo','admin','manager','compliance','investor_relations','web_editor','finance','staff')),
  department_id     uuid references departments(id),
  all_companies     boolean not null default false,
  password_hash     text not null,
  totp_secret_enc   text,
  totp_enabled      boolean not null default false,
  recovery_codes    text[] not null default '{}',
  status            text not null default 'active' check (status in ('active', 'disabled')),
  failed_logins     int not null default 0,
  locked_until      timestamptz,
  whatsapp_alerts   boolean not null default false,
  email_alerts      boolean not null default true,
  digest_hour       int check (digest_hour between 0 and 23),
  last_login_at     timestamptz,
  password_changed_at timestamptz not null default now(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create trigger users_touch before update on users for each row execute function touch_updated_at();

alter table departments add constraint departments_head_fk foreign key (head_id) references users(id);

create table user_companies (
  user_id    uuid not null references users(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  primary key (user_id, company_id)
);

create table sessions (
  id           uuid primary key default gen_random_uuid(),
  token_hash   text not null unique,
  user_id      uuid not null references users(id) on delete cascade,
  mfa_passed   boolean not null default false,
  ip           text,
  user_agent   text,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at   timestamptz not null
);
create index sessions_user_idx on sessions(user_id);

-- Login attempts, for rate limiting by IP and by account.
create table login_attempts (
  id         bigserial primary key,
  email      text,
  ip         text,
  success    boolean not null,
  at         timestamptz not null default now()
);
create index login_attempts_ip_at on login_attempts(ip, at desc);
create index login_attempts_email_at on login_attempts(email, at desc);

create table authorities (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  short_name text,
  kind       text not null default 'government'
);

-- ── Document vault ───────────────────────────────────────────────────────────

create table documents (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid references companies(id),
  title              text not null,
  category           text not null default 'general',
  confidentiality    text not null default 'internal' check (confidentiality in ('public','internal','confidential','restricted')),
  lease_id           uuid,
  correspondence_id  uuid,
  tags               text[] not null default '{}',
  current_version    int not null default 0,
  ocr_text           text,
  search             tsvector generated always as (
                        setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
                        setweight(to_tsvector('simple', tags_text(tags)), 'B') ||
                        setweight(to_tsvector('simple', coalesce(ocr_text, '')), 'C')
                      ) stored,
  created_by         uuid references users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz
);
create index documents_search_idx on documents using gin(search);
create index documents_company_idx on documents(company_id);
create trigger documents_touch before update on documents for each row execute function touch_updated_at();

create table document_versions (
  id           uuid primary key default gen_random_uuid(),
  document_id  uuid not null references documents(id) on delete cascade,
  version      int not null,
  storage_key  text not null,
  filename     text not null,
  mime         text not null,
  size_bytes   bigint not null,
  sha256       text not null,
  note         text,
  uploaded_by  uuid references users(id),
  uploaded_at  timestamptz not null default now(),
  unique (document_id, version)
);

-- ── Leases & licences ────────────────────────────────────────────────────────

create table leases (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id),
  lease_no        text not null,
  name            text not null,
  minerals        text[] not null default '{}',
  district        text,
  area_hectares   numeric(12,2),
  licence_type    text not null default 'mining_lease',
  status          text not null default 'active' check (status in ('applied','active','renewal_due','suspended','expired','relinquished')),
  granted_on      date,
  expires_on      date,
  annual_fee      numeric(14,2),
  fee_currency    text not null default 'PKR',
  fee_due_month   int check (fee_due_month between 1 and 12),
  royalty_rate    text,
  conditions      text,
  polygon         jsonb,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (company_id, lease_no)
);
create trigger leases_touch before update on leases for each row execute function touch_updated_at();

-- ── Correspondence & tasks ───────────────────────────────────────────────────

create sequence correspondence_seq;

create table correspondence (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique default ('IN-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('correspondence_seq')::text, 4, '0')),
  company_id      uuid references companies(id),
  authority_id    uuid references authorities(id),
  their_ref       text,
  subject         text not null,
  summary         text,
  received_via    text not null default 'post' check (received_via in ('post','whatsapp','email','hand','portal')),
  received_at     timestamptz not null default now(),
  letter_date     date,
  lease_id        uuid references leases(id),
  document_id     uuid references documents(id),
  raw_text        text,
  ai_extraction   jsonb,
  status          text not null default 'open' check (status in ('triage','open','closed','archived')),
  created_by      uuid references users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create trigger correspondence_touch before update on correspondence for each row execute function touch_updated_at();

create sequence task_seq;

create table tasks (
  id                 uuid primary key default gen_random_uuid(),
  ref                text not null unique default ('T-' || lpad(nextval('task_seq')::text, 5, '0')),
  company_id         uuid references companies(id),
  department_id      uuid references departments(id),
  correspondence_id  uuid references correspondence(id) on delete set null,
  lease_id           uuid references leases(id) on delete set null,
  lead_id            uuid,
  title              text not null,
  description        text,
  kind               text not null default 'action' check (kind in ('action','committee','submission','payment','renewal','filing','followup','inspection')),
  priority           text not null default 'normal' check (priority in ('low','normal','high','critical')),
  owner_id           uuid references users(id),
  due_at             timestamptz not null,
  status             text not null default 'open' check (status in ('open','in_progress','done','cancelled')),
  escalation_level   int not null default 0,
  requires_proof     boolean not null default true,
  proof_document_id  uuid references documents(id),
  completion_note    text,
  completed_at       timestamptz,
  completed_by       uuid references users(id),
  source             text not null default 'manual' check (source in ('manual','ai','compliance_calendar','lead','lease')),
  source_key         text unique,
  created_by         uuid references users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index tasks_due_idx on tasks(status, due_at);
create index tasks_owner_idx on tasks(owner_id, status);
create trigger tasks_touch before update on tasks for each row execute function touch_updated_at();

create table task_events (
  id         bigserial primary key,
  task_id    uuid not null references tasks(id) on delete cascade,
  company_id uuid,
  actor_id   uuid references users(id),
  type       text not null,
  note       text,
  at         timestamptz not null default now()
);
create index task_events_task_idx on task_events(task_id, at);

-- One row per reminder actually sent; the unique key makes the scheduler
-- idempotent, so a crash-and-restart can never double-message anyone.
create table reminder_log (
  task_id  uuid not null references tasks(id) on delete cascade,
  kind     text not null,
  sent_at  timestamptz not null default now(),
  primary key (task_id, kind)
);

-- ── Leads & investor relations ───────────────────────────────────────────────

create sequence lead_seq;

create table leads (
  id                 uuid primary key default gen_random_uuid(),
  ref                text not null unique default ('L-' || lpad(nextval('lead_seq')::text, 4, '0')),
  company_id         uuid references companies(id),
  kind               text not null default 'investor' check (kind in ('investor','buyer','partner','general')),
  name               text not null,
  entity             text,
  email              text,
  phone              text,
  country            text,
  interested_company text,
  interested_sites   text,
  field_visit        text,
  message            text,
  source             text not null default 'manual' check (source in ('website_investor','website_contact','website_document','manual','whatsapp','referral','event')),
  source_detail      jsonb,
  stage              text not null default 'new' check (stage in ('new','qualified','nda','data_room','site_visit','term_sheet','won','lost')),
  score              int not null default 0,
  owner_id           uuid references users(id),
  est_value_usd      numeric(16,2),
  next_followup_at   timestamptz,
  last_contacted_at  timestamptz,
  lost_reason        text,
  duplicate_of       uuid references leads(id),
  search             tsvector generated always as (
                        to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(entity,'') || ' ' || coalesce(email,'') || ' ' || coalesce(country,'') || ' ' || coalesce(message,''))
                      ) stored,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index leads_stage_idx on leads(stage);
create index leads_email_idx on leads(lower(email));
create index leads_search_idx on leads using gin(search);
create trigger leads_touch before update on leads for each row execute function touch_updated_at();

alter table tasks add constraint tasks_lead_fk foreign key (lead_id) references leads(id) on delete set null;

create table lead_activities (
  id         bigserial primary key,
  lead_id    uuid not null references leads(id) on delete cascade,
  company_id uuid,
  actor_id   uuid references users(id),
  type       text not null check (type in ('note','call','email','meeting','stage','assign','data_room','system')),
  body       text,
  at         timestamptz not null default now()
);
create index lead_activities_lead_idx on lead_activities(lead_id, at desc);

-- Time-limited, revocable access for an investor to one vault document.
create table data_room_grants (
  id           uuid primary key default gen_random_uuid(),
  lead_id      uuid not null references leads(id) on delete cascade,
  company_id   uuid,
  document_id  uuid not null references documents(id) on delete cascade,
  token_hash   text not null unique,
  expires_at   timestamptz not null,
  max_views    int not null default 10,
  views        int not null default 0,
  last_viewed_at timestamptz,
  revoked_at   timestamptz,
  created_by   uuid references users(id),
  created_at   timestamptz not null default now()
);

-- ── Approvals ────────────────────────────────────────────────────────────────

create table approvals (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid references companies(id),
  kind         text not null check (kind in ('data_room','content_publish','expense','task_extension','general')),
  title        text not null,
  detail       text,
  amount       numeric(16,2),
  currency     text,
  payload      jsonb not null default '{}',
  status       text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  requested_by uuid references users(id),
  decided_by   uuid references users(id),
  decided_at   timestamptz,
  decision_note text,
  created_at   timestamptz not null default now()
);
create index approvals_status_idx on approvals(status, created_at desc);

-- ── Website CMS ──────────────────────────────────────────────────────────────

create table cms_entries (
  id            uuid primary key default gen_random_uuid(),
  type          text not null check (type in ('news','gallery','document','faq','director','setting','announcement')),
  slug          text not null,
  title         text not null,
  data          jsonb not null default '{}',
  status        text not null default 'draft' check (status in ('draft','scheduled','published','archived')),
  published_data jsonb,
  published_at  timestamptz,
  scheduled_for timestamptz,
  sort_order    int not null default 0,
  version       int not null default 1,
  updated_by    uuid references users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (type, slug)
);
create trigger cms_entries_touch before update on cms_entries for each row execute function touch_updated_at();

create table cms_revisions (
  id         bigserial primary key,
  entry_id   uuid not null references cms_entries(id) on delete cascade,
  version    int not null,
  title      text not null,
  data       jsonb not null,
  action     text not null,
  author_id  uuid references users(id),
  at         timestamptz not null default now()
);
create index cms_revisions_entry_idx on cms_revisions(entry_id, version desc);

-- ── Notifications outbox ─────────────────────────────────────────────────────

create table notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references users(id) on delete cascade,
  channel     text not null check (channel in ('in_app','email','whatsapp')),
  kind        text not null,
  title       text not null,
  body        text not null,
  link        text,
  dedupe_key  text,
  status      text not null default 'queued' check (status in ('queued','sending','sent','failed','skipped')),
  attempts    int not null default 0,
  last_error  text,
  read_at     timestamptz,
  sent_at     timestamptz,
  created_at  timestamptz not null default now(),
  unique (channel, dedupe_key)
);
create index notifications_user_idx on notifications(user_id, channel, created_at desc);
create index notifications_queue_idx on notifications(status, created_at) where status = 'queued';

-- Small job table for background work that is too slow for a request
-- (OCR + AI reading). Claimed with FOR UPDATE SKIP LOCKED.
create table jobs (
  id          bigserial primary key,
  kind        text not null,
  payload     jsonb not null default '{}',
  status      text not null default 'queued' check (status in ('queued','running','done','failed')),
  attempts    int not null default 0,
  run_after   timestamptz not null default now(),
  last_error  text,
  created_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index jobs_queue_idx on jobs(status, run_after) where status = 'queued';

create table settings (
  key        text primary key,
  value      jsonb not null,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);

-- Per-site API keys for the public ingest / content API (gbmines.com).
create table api_keys (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  key_hash    text not null unique,
  key_prefix  text not null,
  scopes      text[] not null default '{}',
  last_used_at timestamptz,
  revoked_at  timestamptz,
  created_by  uuid references users(id),
  created_at  timestamptz not null default now()
);

-- ── Tamper-evident audit log ─────────────────────────────────────────────────
-- Each row's hash covers its own content plus the previous row's hash, so
-- editing or deleting any past row breaks the chain from that point on.
-- The app role can only INSERT through audit_append(); it has no UPDATE or
-- DELETE grant on this table at all.

create table audit_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  actor_id   uuid,
  actor_label text not null,
  action     text not null,
  entity     text not null,
  entity_id  text,
  company_id uuid,
  ip         text,
  details    jsonb not null default '{}',
  prev_hash  text not null,
  hash       text not null
);
create index audit_log_entity_idx on audit_log(entity, entity_id);
create index audit_log_at_idx on audit_log(at desc);

create or replace function audit_append(
  p_actor_id uuid, p_actor_label text, p_action text, p_entity text,
  p_entity_id text, p_company_id uuid, p_ip text, p_details jsonb
) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_prev text;
  v_at   timestamptz := clock_timestamp();
  v_hash text;
  v_id   bigint;
begin
  -- Serialise appends so two writers can never both chain off the same row.
  perform pg_advisory_xact_lock(727274);
  select hash into v_prev from audit_log order by id desc limit 1;
  v_prev := coalesce(v_prev, 'GENESIS');
  v_hash := encode(digest(
    v_prev || '|' || to_char(v_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' ||
    coalesce(p_actor_id::text, '') || '|' || p_action || '|' || p_entity || '|' ||
    coalesce(p_entity_id, '') || '|' || coalesce(p_details::text, '{}'), 'sha256'), 'hex');
  insert into audit_log (at, actor_id, actor_label, action, entity, entity_id, company_id, ip, details, prev_hash, hash)
  values (v_at, p_actor_id, p_actor_label, p_action, p_entity, p_entity_id, p_company_id, p_ip, coalesce(p_details, '{}'), v_prev, v_hash)
  returning id into v_id;
  return v_id;
end $$;

-- Walks the chain and returns the first broken row id, or NULL if intact.
create or replace function audit_verify() returns bigint
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  v_prev text := 'GENESIS';
  v_hash text;
begin
  for r in select * from audit_log order by id loop
    v_hash := encode(digest(
      v_prev || '|' || to_char(r.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' ||
      coalesce(r.actor_id::text, '') || '|' || r.action || '|' || r.entity || '|' ||
      coalesce(r.entity_id, '') || '|' || coalesce(r.details::text, '{}'), 'sha256'), 'hex');
    if r.prev_hash <> v_prev or r.hash <> v_hash then
      return r.id;
    end if;
    v_prev := r.hash;
  end loop;
  return null;
end $$;

-- ── Row-level security ───────────────────────────────────────────────────────

alter table departments       enable row level security;
alter table documents         enable row level security;
alter table document_versions enable row level security;
alter table leases            enable row level security;
alter table correspondence    enable row level security;
alter table tasks             enable row level security;
alter table task_events       enable row level security;
alter table leads             enable row level security;
alter table lead_activities   enable row level security;
alter table data_room_grants  enable row level security;
alter table approvals         enable row level security;
alter table notifications     enable row level security;
alter table audit_log         enable row level security;

create policy scope on departments    using (app_can_access_company(company_id)) with check (app_can_access_company(company_id));
create policy scope on leases         using (app_can_access_company(company_id)) with check (app_can_access_company(company_id));
create policy scope on correspondence using (app_can_access_company(company_id)) with check (app_can_access_company(company_id));
create policy scope on task_events    using (app_can_access_company(company_id)) with check (app_can_access_company(company_id));
create policy scope on lead_activities using (app_can_access_company(company_id)) with check (app_can_access_company(company_id));
create policy scope on data_room_grants using (app_can_access_company(company_id)) with check (app_can_access_company(company_id));
create policy scope on approvals      using (app_can_access_company(company_id)) with check (app_can_access_company(company_id));

-- Staff without a broader role see only tasks they own; everyone else sees
-- tasks within their company scope.
create policy scope on tasks
  using (app_can_access_company(company_id) and (app_role() <> 'staff' or owner_id = app_user_id()))
  with check (app_can_access_company(company_id));

-- Leads carry personal data of outside investors: only roles that work them.
create policy scope on leads
  using (app_can_access_company(company_id) and app_role() in ('ceo','admin','investor_relations','manager','system'))
  with check (app_can_access_company(company_id) and app_role() in ('ceo','admin','investor_relations','manager','system'));

-- Restricted documents are visible to the CEO and administrators only.
create policy scope on documents
  using (app_can_access_company(company_id) and (confidentiality <> 'restricted' or app_is_exec()))
  with check (app_can_access_company(company_id) and (confidentiality <> 'restricted' or app_is_exec()));

create policy scope on document_versions
  using (exists (select 1 from documents d where d.id = document_id))
  with check (exists (select 1 from documents d where d.id = document_id));

create policy own on notifications
  using (app_is_system() or user_id = app_user_id())
  with check (app_is_system() or user_id = app_user_id());

create policy read_exec on audit_log for select using (app_is_exec());
