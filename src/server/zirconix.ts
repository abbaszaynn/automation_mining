import postgres from "postgres";
import { env } from "./env";

/**
 * Read-only connection to Zirconix, the finance app and the one book of money.
 *
 * It signs in as `ops_reader`, a role that can read only the summary views in
 * Zirconix's `ops` schema and whose every transaction is read-only. Nothing
 * here can create, change or approve money: that happens in Zirconix, with
 * its four-director approvals and receipts.
 */
const g = globalThis as unknown as { __dzZirconix?: postgres.Sql };

function client(): postgres.Sql | null {
  if (!env.zirconixUrl) return null;
  g.__dzZirconix ??= postgres(env.zirconixUrl, {
    transform: postgres.camel,
    max: 3,
    idle_timeout: 30,
    connect_timeout: 8,
    prepare: false, // Supabase pooler
    onnotice: () => {},
    // Amounts are numeric(18,2): plain numbers are exact to well beyond any balance here.
    types: { numeric: { to: 1700, from: [1700], serialize: (x: number) => String(x), parse: (x: string) => Number(x) } },
  });
  return g.__dzZirconix;
}

export type Zx = postgres.TransactionSql;

export type ZxResult<T> = { ok: true; data: T; demo: boolean } | { ok: false; reason: "not_connected" | "unreachable"; message: string };

/** Runs `fn` in a read-only transaction. Never throws: pages show the reason instead. */
export async function zirconix<T>(fn: (zx: Zx) => Promise<T>): Promise<ZxResult<T>> {
  const sql = client();
  if (!sql) return { ok: false, reason: "not_connected", message: "ZIRCONIX_DATABASE_URL is not set." };
  try {
    const data = (await sql.begin("read only", (zx) => fn(zx))) as T;
    return { ok: true, data, demo: env.zirconixDemo };
  } catch (err) {
    console.error("[zirconix]", err);
    return { ok: false, reason: "unreachable", message: err instanceof Error ? err.message : String(err) };
  }
}
