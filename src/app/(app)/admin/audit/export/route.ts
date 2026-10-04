import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";

/** Full audit log as CSV, including the hash chain so it can be verified offline. */
export async function GET() {
  const { ctx } = await requireUser("audit.view");
  const rows = await withCtx(ctx, async (tx) => {
    const r = await tx`select id, at, actor_label, action, entity, entity_id, company_id, ip, details, prev_hash, hash from audit_log order by id`;
    await audit(tx, ctx, "export.audit", "audit_log", null, { rows: r.length });
    return r;
  });
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : typeof v === "object" && !(v instanceof Date) ? JSON.stringify(v) : v instanceof Date ? v.toISOString() : String(v);
    // Neutralise spreadsheet formula injection as well as quoting.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const header = ["id", "at_utc", "actor", "action", "entity", "entity_id", "company_id", "ip", "details", "prev_hash", "hash"];
  const body = rows.map((r) => [r.id, r.at, r.actorLabel, r.action, r.entity, r.entityId, r.companyId, r.ip, r.details, r.prevHash, r.hash].map(esc).join(","));
  return new Response([header.join(","), ...body].join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
