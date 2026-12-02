import { seed } from "../../../../../scripts/seed";
import { fillDemoOps, linkDemoInvestor } from "../../../../../scripts/zirconix-demo";
import { asSystem, sql } from "@/server/db";
import { env } from "@/server/env";

/**
 * Public demo only: wipes everything visitors changed and loads the demo data
 * again. Called nightly by Vercel Cron, which sends CRON_SECRET as a Bearer
 * token. demo_reset() exists only in the demo database (db/demo/demo-reset.sql).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!env.demoMode) return new Response("Not found", { status: 404 });
  if (!env.cronSecret || req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const started = Date.now();
  await sql`select demo_reset()`;
  await seed({ demo: true, saveCredentials: false });
  await asSystem(async (tx) => {
    const [hilal] = await tx<{ id: string }[]>`select id from projects where name ilike '%hilal%' order by created_at limit 1`;
    await fillDemoOps(tx, hilal?.id ?? null);
    if (hilal) await linkDemoInvestor(tx, hilal.id);
  });
  return Response.json({ ok: true, seconds: Math.round((Date.now() - started) / 1000) });
}
