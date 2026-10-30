import "./env";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { startEmbeddedPostgres } from "./db-start";
import { migrate } from "./migrate";

/**
 * One command for local development: database, migrations, first-run seed,
 * then the web app and the background worker side by side.
 */
/** Resolves true when nothing is listening on the port yet. */
const portFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const srv = createServer()
      .once("error", () => resolve(false))
      .once("listening", () => srv.close(() => resolve(true)))
      .listen(port, "127.0.0.1");
  });

async function main() {
  // A copy left running in another window is the usual cause of a failed start.
  const busy = [];
  for (const port of [9100, Number(process.env.EMBEDDED_PG_PORT ?? 54329)]) if (!(await portFree(port))) busy.push(port);
  if (busy.length) {
    console.error(`\n✖ Port ${busy.join(" and ")} already in use: the platform (or its database) is still running from an earlier start.`);
    console.error("  Stop it with Ctrl+C in that window, or close everything with:");
    console.error(
      process.platform === "win32"
        ? `  Get-Process -Name postgres -ErrorAction SilentlyContinue | Stop-Process -Force; Get-NetTCPConnection -State Listen -LocalPort ${busy.join(",")} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | Where-Object { $_ -gt 0 } | % { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }\n`
        : `  kill $(lsof -t -i:${busy.join(" -i:")})\n`
    );
    process.exit(1);
  }
  const pg = await startEmbeddedPostgres();
  await migrate();
  const { seedIfEmpty } = await import("./seed");
  await seedIfEmpty();
  // Demo data: serve sample Zirconix figures unless a real Zirconix is configured.
  const { startZirconixDemo } = await import("./zirconix-demo");
  const zirconixDemo = await startZirconixDemo().catch((err) => {
    console.warn("› Sample Zirconix figures unavailable:", err instanceof Error ? err.message : err);
    return null;
  });
  if (zirconixDemo) {
    process.env.ZIRCONIX_DATABASE_URL = zirconixDemo;
    process.env.ZIRCONIX_DEMO = "true";
    console.log("› Finance shows sample Zirconix figures (set ZIRCONIX_DATABASE_URL for the real ones)");
  }

  const children: ChildProcess[] = [];
  const run = (label: string, cmd: string) => {
    const child = spawn(cmd, { stdio: ["ignore", "pipe", "pipe"], shell: true });
    const print = (chunk: Buffer) =>
      chunk
        .toString()
        .split(/\r?\n/)
        .filter(Boolean)
        .forEach((line) => console.log(`[${label}] ${line}`));
    child.stdout?.on("data", print);
    child.stderr?.on("data", print);
    children.push(child);
  };
  run("web", "npx next dev -p 9100");
  run("worker", "npx tsx src/server/worker/index.ts");

  const stop = async () => {
    children.forEach((c) => c.kill());
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((err) => {
  console.error("✖ Could not start:", err ?? "unknown error (the database did not start; see .data/pg for its log)");
  process.exit(1);
});
