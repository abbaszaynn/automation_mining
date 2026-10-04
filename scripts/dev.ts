import "./env";
import { spawn, type ChildProcess } from "node:child_process";
import { startEmbeddedPostgres } from "./db-start";
import { migrate } from "./migrate";

/**
 * One command for local development: database, migrations, first-run seed,
 * then the web app and the background worker side by side.
 */
async function main() {
  const pg = await startEmbeddedPostgres();
  await migrate();
  const { seedIfEmpty } = await import("./seed");
  await seedIfEmpty();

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
  console.error(err);
  process.exit(1);
});
