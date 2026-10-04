import ExcelJS from "exceljs";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { keywords } from "@/server/queries/lookups";
import { listTasks, type TaskFilter } from "@/server/queries/tasks";
import { TASK_KIND_LABEL } from "@/server/services/tasks";

/** Excel export of exactly what the Deadlines page is showing. */
export async function GET(req: Request) {
  const { ctx } = await requireUser("tasks.view_all");
  const sp = new URL(req.url).searchParams;
  const view = (sp.get("view") ?? "open") as TaskFilter["view"];
  const rows = await withCtx(ctx, async (tx) => {
    const r = await listTasks(tx, { view, words: keywords(sp.get("q") ?? undefined), ownerId: sp.get("owner") ?? undefined, kind: sp.get("kind") ?? undefined, limit: 5000 });
    await audit(tx, ctx, "export.deadlines", "task", null, { view, rows: r.length });
    return r;
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = "Durr & Zircon Operations";
  const ws = wb.addWorksheet("Deadlines", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { header: "Ref", key: "ref", width: 10 },
    { header: "Task", key: "title", width: 56 },
    { header: "Type", key: "kind", width: 18 },
    { header: "Priority", key: "priority", width: 10 },
    { header: "Company", key: "company", width: 28 },
    { header: "Authority", key: "authority", width: 14 },
    { header: "Owner", key: "owner", width: 18 },
    { header: "Due (PKT)", key: "due", width: 18 },
    { header: "Status", key: "status", width: 12 },
    { header: "Escalation", key: "esc", width: 12 },
    { header: "Completed", key: "done", width: 18 },
  ];
  ws.getRow(1).font = { bold: true };
  const pkt = (d: Date | null) => (d ? new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 16).replace("T", " ") : "");
  for (const t of rows) {
    ws.addRow({
      ref: t.ref, title: t.title, kind: TASK_KIND_LABEL[t.kind] ?? t.kind, priority: t.priority, company: t.companyName ?? "",
      authority: t.authority ?? "", owner: t.ownerName ?? "", due: pkt(t.dueAt), status: t.status,
      esc: ["", "Dept head", "CEO"][t.escalationLevel] ?? "", done: pkt(t.completedAt),
    });
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Response(new Uint8Array(buf as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="deadlines-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
