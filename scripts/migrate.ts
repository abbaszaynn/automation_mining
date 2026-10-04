import "./env";
import postgres from "postgres";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const IDENT = /^[a-z_][a-z0-9_]*$/;

/**
 * Applies db/migrations/*.sql in order, once each, as the schema owner.
 * Also makes sure the low-privilege application role exists, because the
 * migrations grant to it.
 */
export async function migrate() {
  const ownerUrl = process.env.DATABASE_OWNER_URL;
  const appRole = process.env.APP_DB_ROLE ?? "dz_app";
  const appPassword = process.env.APP_DB_PASSWORD;
  if (!ownerUrl) throw new Error("DATABASE_OWNER_URL is not set");
  if (!appPassword) throw new Error("APP_DB_PASSWORD is not set");
  if (!IDENT.test(appRole)) throw new Error(`APP_DB_ROLE "${appRole}" is not a safe identifier`);

  const sql = postgres(ownerUrl, { onnotice: () => {}, max: 1 });
  try {
    const [{ exists }] = await sql`select exists(select 1 from pg_roles where rolname = ${appRole}) as exists`;
    // Role DDL takes no bind parameters: the identifier is validated above and
    // the password is quoted by the server's own literal quoting.
    const [{ lit }] = await sql`select quote_literal(${appPassword}) as lit`;
    if (!exists) {
      await sql.unsafe(`create role ${appRole} login password ${lit} nosuperuser nocreatedb nocreaterole nobypassrls`);
      console.log(`› Created application role ${appRole}`);
    } else {
      await sql.unsafe(`alter role ${appRole} login password ${lit} nosuperuser nobypassrls`);
    }

    await sql`create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())`;
    const applied = new Set((await sql<{ name: string }[]>`select name from _migrations`).map((r) => r.name));

    const dir = path.resolve("db/migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const body = readFileSync(path.join(dir, file), "utf8").replaceAll("{{APP_ROLE}}", appRole);
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`insert into _migrations (name) values (${file})`;
      });
      console.log(`› Applied ${file}`);
    }
  } finally {
    await sql.end();
  }
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("scripts/migrate.ts")) {
  migrate().then(
    () => console.log("› Migrations up to date"),
    (err) => {
      console.error(err);
      process.exit(1);
    }
  );
}
