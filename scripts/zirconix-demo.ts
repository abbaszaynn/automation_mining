import postgres from "postgres";

/**
 * Sample Zirconix for local development and demos.
 *
 * Creates a `zirconix_demo` database beside the platform's own, holding the
 * same `ops` read-only views the real Zirconix exposes (here as plain tables
 * of made-up figures), and the same `ops_reader` role. The Finance page and
 * the investor portal then work end to end without touching real money.
 *
 * Only runs on a demo database (settings.demo_data = true), and only when
 * ZIRCONIX_DATABASE_URL is not set. Returns the URL to connect with.
 */
const READER_PASSWORD = "ops-reader-demo";
const ID = {
  project: "7a1c0000-0000-4000-8000-000000000001",
  durr: "7a1c0000-0000-4000-8000-0000000000a1",
  zircon: "7a1c0000-0000-4000-8000-0000000000a2",
  cash: "7a1c0000-0000-4000-8000-0000000000a3",
  investorA: "7a1c0000-0000-4000-8000-0000000000b1",
  investorB: "7a1c0000-0000-4000-8000-0000000000b2",
};
export const DEMO_INVESTOR_EMAIL = "investor.demo@gbmines.com";

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export async function startZirconixDemo(): Promise<string | null> {
  const ownerUrl = process.env.DATABASE_OWNER_URL;
  if (!ownerUrl || process.env.ZIRCONIX_DATABASE_URL) return null;

  const ops = postgres(ownerUrl, { max: 1, onnotice: () => {} });
  try {
    const [demo] = await ops`select value from settings where key = 'demo_data'`;
    if (demo?.value !== true) return null;
    const [{ exists }] = await ops`select exists (select 1 from pg_database where datname = 'zirconix_demo') as exists`;
    if (!exists) await ops`create database zirconix_demo`;

    const [hilal] = await ops`select id from projects where name ilike '%hilal%' order by created_at limit 1`;
    const url = new URL(ownerUrl);
    url.pathname = "/zirconix_demo";
    const zx = postgres(url.toString(), { max: 1, onnotice: () => {} });
    try {
      await fill(zx, hilal?.id ?? null);
    } finally {
      await zx.end();
    }
    await linkDemoInvestor(ops, hilal?.id ?? null);

    const reader = new URL(url);
    reader.username = "ops_reader";
    reader.password = READER_PASSWORD;
    return reader.toString();
  } finally {
    await ops.end();
  }
}

/** Rebuilt on every start, so the sample always looks recent. Fixed ids keep links working. */
async function fill(zx: postgres.Sql, opsProjectId: string | null) {
  await zx.begin(async (tx) => {
    await tx`drop schema if exists ops cascade`;
    await tx`create schema ops`;
    await tx.unsafe(`
      create table ops.accounts (id uuid primary key, name text, kind text, bank_label text, is_active boolean,
        deposited numeric(18,2), transferred_out numeric(18,2), balance numeric(18,2));
      create table ops.projects (id uuid primary key, code text, name text, status text, ops_project_id uuid);
      create table ops.investors (id uuid primary key, name text, email text, phone text);
      create table ops.commitments (investor_id uuid, project_id uuid, committed_amount numeric(18,2), agreement_date date, share_percent numeric(6,3));
      create table ops.deposits (id uuid primary key default gen_random_uuid(), deposit_date date, amount numeric(18,2), account_id uuid, account_name text,
        source_type text, source_name text, investor_id uuid, project_id uuid, created_at timestamptz default now());
      create table ops.transfers (id uuid primary key default gen_random_uuid(), transfer_date date, amount numeric(18,2), account_id uuid,
        project_id uuid, status text, created_at timestamptz default now());
      create table ops.project_spending (project_id uuid, id uuid primary key default gen_random_uuid(), spent_on date, category text, payee text,
        amount numeric(18,2), receipt_count int, spent_by text, created_at timestamptz default now());
      create table ops.project_finance (project_id uuid primary key, code text, name text, status text, ops_project_id uuid,
        invested numeric(18,2), committed numeric(18,2), transferred numeric(18,2), spent numeric(18,2));
    `);

    const accounts = [
      { id: ID.durr, name: "Durr Mines — bank (sample)", kind: "bank", bankLabel: "HBL Gilgit" },
      { id: ID.zircon, name: "Zircon Mines — bank (sample)", kind: "bank", bankLabel: "MCB Skardu" },
      { id: ID.cash, name: "Cash in hand (sample)", kind: "cash", bankLabel: null },
    ];
    await tx`insert into ops.projects values (${ID.project}, 'hilal-abad', 'Project Hilal Abad', 'planning', ${opsProjectId})`;
    await tx`insert into ops.investors values (${ID.investorA}, 'Sample Investor A', null, null), (${ID.investorB}, 'Sample Investor B', null, null)`;
    await tx`insert into ops.commitments values
      (${ID.investorA}, ${ID.project}, 10000000, ${day(-60)}, 40), (${ID.investorB}, ${ID.project}, 5000000, ${day(-45)}, 20)`;

    const name = Object.fromEntries(accounts.map((a) => [a.id, a.name]));
    const deposits: [number, number, string, string, string | null, string | null][] = [
      [-55, 4000000, ID.zircon, "investor", ID.investorA, ID.project],
      [-40, 2500000, ID.zircon, "investor", ID.investorB, ID.project],
      [-20, 2000000, ID.zircon, "investor", ID.investorA, ID.project],
      [-30, 1500000, ID.durr, "director", null, null],
      [-6, 750000, ID.durr, "investor", null, null], // not yet tagged to a project
    ];
    for (const [d, amount, account, source, investor, project] of deposits) {
      const sourceName = investor === ID.investorA ? "Sample Investor A" : investor === ID.investorB ? "Sample Investor B" : source === "director" ? "Zain Abbas" : "Sample Investor C";
      await tx`insert into ops.deposits (deposit_date, amount, account_id, account_name, source_type, source_name, investor_id, project_id)
               values (${day(d)}, ${amount}, ${account}, ${name[account]}, ${source}, ${sourceName}, ${investor}, ${project})`;
    }
    const transfers: [number, number, string, string | null][] = [
      [-35, 1800000, ID.zircon, ID.project],
      [-12, 1200000, ID.zircon, ID.project],
      [-10, 250000, ID.durr, null], // office running costs
      [-8, 60000, ID.cash, null],
    ];
    for (const [d, amount, account, project] of transfers) {
      await tx`insert into ops.transfers (transfer_date, amount, account_id, project_id, status) values (${day(d)}, ${amount}, ${account}, ${project}, 'confirmed')`;
    }
    // Cash was topped up from the bank in this sample, so give it a deposit too.
    await tx`insert into ops.deposits (deposit_date, amount, account_id, account_name, source_type, source_name)
             values (${day(-9)}, 100000, ${ID.cash}, ${name[ID.cash]}, 'director', 'Zain Abbas')`;

    const spending: [number, string, string, number, number, string][] = [
      [-33, "survey", "Licensed surveyor, Gilgit", 450000, 1, "Kumail Abbas"],
      [-30, "government_fees", "Mines & Minerals Department", 380000, 2, "Zain Abbas"],
      [-28, "machinery", "Excavator hire (Hilal Abad)", 576000, 1, "Kumail Abbas"],
      [-25, "fuel", "PSO Skardu", 174000, 3, "Kumail Abbas"],
      [-22, "labour", "Site crew wages", 315000, 1, "Kumail Abbas"],
      [-18, "transport", "Mazda truck hire", 96000, 1, "Kumail Abbas"],
      [-15, "food", "Site mess", 74000, 1, "Kumail Abbas"],
      [-11, "legal", "EPA NOC application and documents", 120000, 1, "Zubair Abbas"],
      [-7, "labour", "Site crew wages", 330000, 0, "Kumail Abbas"],
      [-4, "fuel", "PSO Skardu", 116000, 2, "Kumail Abbas"],
    ];
    for (const [d, category, payee, amount, receipts, by] of spending) {
      await tx`insert into ops.project_spending (project_id, spent_on, category, payee, amount, receipt_count, spent_by)
               values (${ID.project}, ${day(d)}, ${category}, ${payee}, ${amount}, ${receipts}, ${by})`;
    }

    // The summaries, computed exactly as Zirconix's views do.
    for (const a of accounts) {
      await tx`
        insert into ops.accounts
        select ${a.id}::uuid, ${a.name}, ${a.kind}, ${a.bankLabel}, true, d, t, d - t from
          (select coalesce(sum(amount), 0) as d from ops.deposits where account_id = ${a.id}) x,
          (select coalesce(sum(amount), 0) as t from ops.transfers where account_id = ${a.id}) y`;
    }
    await tx`
      insert into ops.project_finance
      select p.id, p.code, p.name, p.status, p.ops_project_id,
             (select coalesce(sum(amount), 0) from ops.deposits where project_id = p.id),
             (select coalesce(sum(committed_amount), 0) from ops.commitments where project_id = p.id),
             (select coalesce(sum(amount), 0) from ops.transfers where project_id = p.id),
             (select coalesce(sum(amount), 0) from ops.project_spending where project_id = p.id)
      from ops.projects p`;

    // Same reader as the real one: these views only, read-only transactions.
    const [{ exists }] = await tx`select exists (select 1 from pg_roles where rolname = 'ops_reader') as exists`;
    if (!exists) await tx.unsafe(`create role ops_reader login password '${READER_PASSWORD}'`);
    await tx.unsafe(`
      alter role ops_reader set default_transaction_read_only = on;
      grant connect on database zirconix_demo to ops_reader;
      grant usage on schema ops to ops_reader;
      grant select on all tables in schema ops to ops_reader;
    `);
  });
}

/**
 * A sample investor account, so the investor portal can be shown: same demo
 * password as the other demo accounts, linked to Project Hilal Abad.
 */
async function linkDemoInvestor(ops: postgres.Sql, projectId: string | null) {
  if (!projectId) return;
  await ops.begin(async (tx) => {
    await tx`update projects set zirconix_project_id = ${ID.project} where id = ${projectId} and zirconix_project_id is null`;
    const [existing] = await tx`select id from users where email = ${DEMO_INVESTOR_EMAIL}`;
    if (existing) return;
    const [template] = await tx`select password_hash from users where role = 'admin' order by created_at limit 1`;
    if (!template) return;
    const [u] = await tx`
      insert into users (email, name, title, role, all_companies, password_hash, must_change_password, zirconix_investor_id)
      values (${DEMO_INVESTOR_EMAIL}, 'Sample Investor A', 'Investor, Project Hilal Abad', 'investor', false, ${template.password_hash}, false, ${ID.investorA})
      returning id`;
    await tx`insert into user_projects (user_id, project_id) values (${u.id}, ${projectId})`;
    console.log(`› Demo investor account: ${DEMO_INVESTOR_EMAIL} (same password as the other demo accounts)`);
  });
}
