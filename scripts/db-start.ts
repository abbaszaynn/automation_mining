import "./env";
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Development database: a real PostgreSQL server run from npm binaries, so
 * nobody needs Docker or a Postgres install to work on the platform.
 * Production uses the Docker Compose stack in deploy/ instead.
 */
export async function startEmbeddedPostgres() {
  const dir = path.resolve(".data/pg");
  const port = Number(process.env.EMBEDDED_PG_PORT ?? 54329);
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    user: "postgres",
    password: process.env.EMBEDDED_PG_PASSWORD ?? "postgres",
    port,
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
  });

  if (!existsSync(path.join(dir, "PG_VERSION"))) {
    console.log("› Initialising local PostgreSQL data directory…");
    await pg.initialise();
  }
  await pg.start();
  try {
    await pg.createDatabase("dz_ops");
    console.log("› Created database dz_ops");
  } catch {
    // Already exists.
  }
  console.log(`› PostgreSQL running on localhost:${port}`);
  return pg;
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("scripts/db-start.ts")) {
  startEmbeddedPostgres().then((pg) => {
    const stop = async () => {
      await pg.stop();
      process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });
}
