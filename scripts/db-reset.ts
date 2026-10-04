import "./env";
import postgres from "postgres";
import { rmSync } from "node:fs";
import { migrate } from "./migrate";

/** Development only: wipe the database and stored files, then migrate and seed. */
async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to reset a production database.");
  const sql = postgres(process.env.DATABASE_OWNER_URL!, { onnotice: () => {}, max: 1 });
  await sql.unsafe(`drop schema public cascade; create schema public; grant usage on schema public to public;`);
  await sql.end();
  rmSync(process.env.STORAGE_DIR ?? "./storage", { recursive: true, force: true });
  await migrate();
  const { seed } = await import("./seed");
  await seed();
  const { sql: app } = await import("../src/server/db");
  await app.end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
