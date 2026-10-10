import postgres from "postgres";
import { env } from "./env";
import type { Role } from "@/lib/permissions";

/**
 * One pool per process. Columns come back camelCased, and `tx(obj)` insert
 * helpers accept camelCase keys. TLS comes from `?sslmode=require` in the URL.
 * Behind a transaction pooler (Supabase/Supavisor on port 6543) prepared
 * statements must be off; every request context is set per transaction, so
 * nothing else depends on keeping one server connection.
 */
const g = globalThis as unknown as { __dzSql?: postgres.Sql };
export const sql: postgres.Sql =
  g.__dzSql ??
  postgres(env.databaseUrl, {
    transform: postgres.camel,
    max: env.dbPoolMax,
    idle_timeout: 30,
    prepare: env.dbPrepare,
    onnotice: () => {},
  });
if (!env.isProd) g.__dzSql = sql;

export type Tx = postgres.TransactionSql;

/** Who is acting. Becomes Postgres settings that the RLS policies read. */
export type Ctx = {
  userId: string | null;
  role: Role | "system" | "anonymous";
  allCompanies: boolean;
  companyIds: string[];
  /** For the audit log. */
  label: string;
  ip?: string | null;
};

export const SYSTEM: Ctx = { userId: null, role: "system", allCompanies: true, companyIds: [], label: "System" };

/**
 * Run `fn` in a transaction whose row-level-security context is `ctx`.
 * Every data access in the app goes through here.
 */
export async function withCtx<T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const result = await sql.begin(async (tx) => {
    await tx`
      select set_config('app.user_id', ${ctx.userId ?? ""}, true),
             set_config('app.role', ${ctx.role}, true),
             set_config('app.all_companies', ${ctx.allCompanies ? "on" : "off"}, true),
             set_config('app.company_ids', ${ctx.companyIds.join(",")}, true)`;
    return fn(tx);
  });
  return result as T;
}

export function asSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withCtx(SYSTEM, fn);
}
