"use server";

import ExcelJS from "exceljs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action";
import { formObject, guard, UserError } from "@/server/action";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { createTask } from "@/server/services/tasks";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();

const LeaseForm = z.object({
  companyId: z.string().uuid("Choose the licence holder"),
  leaseNo: z.string().trim().min(2, "Enter the licence number").max(60),
  name: z.string().trim().min(2).max(160),
  minerals: z.string().optional(),
  district: z.string().max(120).optional(),
  areaHectares: z.coerce.number().min(0).max(1e7).optional(),
  licenceType: z.enum(["mining_lease", "exploration_licence", "reconnaissance_licence", "prospecting_licence", "quarry_lease"]),
  status: z.enum(["applied", "active", "renewal_due", "suspended", "expired", "relinquished"]),
  grantedOn: date,
  expiresOn: date,
  annualFee: z.coerce.number().min(0).optional(),
  feeDueMonth: z.coerce.number().int().min(1).max(12).optional(),
  royaltyRate: z.string().max(200).optional(),
  conditions: z.string().max(4000).optional(),
  notes: z.string().max(4000).optional(),
});

function toRow(i: z.infer<typeof LeaseForm>) {
  return {
    companyId: i.companyId,
    leaseNo: i.leaseNo,
    name: i.name,
    minerals: (i.minerals ?? "").split(",").map((m) => m.trim()).filter(Boolean),
    district: i.district ?? null,
    areaHectares: i.areaHectares ?? null,
    licenceType: i.licenceType,
    status: i.status,
    grantedOn: i.grantedOn ?? null,
    expiresOn: i.expiresOn ?? null,
    annualFee: i.annualFee ?? null,
    feeDueMonth: i.feeDueMonth ?? null,
    royaltyRate: i.royaltyRate ?? null,
    conditions: i.conditions ?? null,
    notes: i.notes ?? null,
  };
}

export async function saveLeaseAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return guard(async () => {
    const { ctx } = await requireUser("leases.manage");
    const id = (fd.get("id") as string) || null;
    const i = LeaseForm.parse(formObject(fd));
    const row = toRow(i);
    const saved = await withCtx(ctx, async (tx) => {
      if (id) {
        const [r] = await tx`update leases set ${tx(row)} where id = ${id} returning id, company_id`;
        if (!r) throw new UserError("Lease not found.");
        // A changed expiry date means a new renewal cycle: drop the old,
        // unstarted renewal task so the calendar regenerates it.
        await tx`delete from tasks where lease_id = ${id} and source = 'lease' and kind = 'renewal' and status = 'open' and source_key not like ${`%${i.expiresOn ?? "none"}`}`;
        await audit(tx, ctx, "lease.updated", "lease", id, { leaseNo: i.leaseNo }, i.companyId);
        return r.id as string;
      }
      const [r] = await tx`insert into leases ${tx(row)} returning id`;
      await audit(tx, ctx, "lease.created", "lease", r.id, { leaseNo: i.leaseNo }, i.companyId);
      return r.id as string;
    });
    // Let the worker pick up new dates on its next pass.
    await withCtx(ctx, (tx) => tx`delete from settings where key = 'worker.calendar_ran'`).catch(() => {});
    revalidatePath("/leases");
    return ok(id ? "Lease saved. Renewal and fee deadlines will update within a few minutes." : "Lease added.", { id: saved });
  });
}

/**
 * One-off migration of an existing Excel register. Matches rows to existing
 * leases by company + licence number, so running it twice updates rather
 * than duplicates.
 */
export async function importLeasesAction(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("leases.manage");
    const file = fd.get("file") as File | null;
    if (!file || file.size === 0) throw new UserError("Choose the Excel file.");
    if (file.size > 5 * 1024 * 1024) throw new UserError("The file is larger than 5 MB.");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as never);
    const ws = wb.worksheets[0];
    if (!ws) throw new UserError("The workbook has no sheets.");

    const header = (ws.getRow(1).values as unknown[]).map((v) => String(v ?? "").trim().toLowerCase());
    const col = (name: string) => header.findIndex((h) => h.startsWith(name));
    const need = ["company", "licence no", "name"];
    for (const n of need) if (col(n) < 0) throw new UserError(`Missing column "${n}". Download the template to see the expected columns.`);

    const cell = (row: ExcelJS.Row, name: string) => {
      const i = col(name);
      if (i < 0) return undefined;
      const v = row.getCell(i).value as unknown;
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      if (v && typeof v === "object" && "text" in (v as object)) return String((v as { text: string }).text);
      return v === null || v === undefined || v === "" ? undefined : String(v).trim();
    };

    let created = 0;
    let updated = 0;
    const problems: string[] = [];
    await withCtx(ctx, async (tx) => {
      const companies = await tx<{ id: string; name: string; legalName: string }[]>`select id, name, legal_name from companies`;
      for (let r = 2; r <= ws.rowCount; r++) {
        const row = ws.getRow(r);
        if (!row.hasValues) continue;
        const companyName = cell(row, "company")?.toLowerCase();
        const company = companies.find((c) => c.name.toLowerCase() === companyName || c.legalName.toLowerCase() === companyName);
        const parsed = LeaseForm.safeParse({
          companyId: company?.id,
          leaseNo: cell(row, "licence no"),
          name: cell(row, "name"),
          minerals: cell(row, "minerals"),
          district: cell(row, "district"),
          areaHectares: cell(row, "area"),
          licenceType: (cell(row, "type") ?? "mining_lease").toLowerCase().replace(/\s+/g, "_"),
          status: (cell(row, "status") ?? "active").toLowerCase().replace(/\s+/g, "_"),
          grantedOn: cell(row, "granted"),
          expiresOn: cell(row, "expires"),
          annualFee: cell(row, "annual fee"),
          feeDueMonth: cell(row, "fee month"),
        });
        if (!parsed.success) {
          problems.push(`Row ${r}: ${company ? parsed.error.issues[0]?.message : `company "${cell(row, "company")}" not found`}`);
          continue;
        }
        const data = toRow(parsed.data);
        const [res] = await tx`
          insert into leases ${tx(data)}
          on conflict (company_id, lease_no) do update set
            name = excluded.name, minerals = excluded.minerals, district = excluded.district, area_hectares = excluded.area_hectares,
            licence_type = excluded.licence_type, status = excluded.status, granted_on = excluded.granted_on,
            expires_on = excluded.expires_on, annual_fee = excluded.annual_fee, fee_due_month = excluded.fee_due_month
          returning (xmax = 0) as inserted`;
        if (res.inserted) created++;
        else updated++;
      }
      await audit(tx, ctx, "lease.imported", "lease", null, { created, updated, problems: problems.length });
    });
    await withCtx(ctx, (tx) => tx`delete from settings where key = 'worker.calendar_ran'`).catch(() => {});
    revalidatePath("/leases");
    const msg = `Imported: ${created} new, ${updated} updated.`;
    if (problems.length) throw new UserError(`${msg} ${problems.length} row(s) skipped — ${problems.slice(0, 3).join("; ")}`);
    return ok(msg);
  });
}

const StageUpdate = z.object({
  id: z.string().uuid(),
  stage: z.enum(["documents", "survey", "committee", "epa_noc", "agreement", "el_fee", "granted"]),
  nextStep: z.string().trim().max(500).optional(),
  nextStepDue: date,
  note: z.string().trim().max(1000).optional(),
});

/** Move a mine along the licensing steps; every change goes into its history. */
export async function updateLeaseStage(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("leases.manage");
    const i = StageUpdate.parse(formObject(fd));
    await withCtx(ctx, async (tx) => {
      const [l] = await tx`select id, name, company_id, stage from leases where id = ${i.id}`;
      if (!l) throw new UserError("Mine not found.");
      await tx`
        update leases set stage = ${i.stage}, next_step = ${i.nextStep ?? null}, next_step_due = ${i.nextStepDue ?? null},
                          stage_updated_at = now(), status = case when ${i.stage} = 'granted' and status = 'applied' then 'active' else status end
        where id = ${i.id}`;
      const note = i.note || (l.stage !== i.stage ? null : i.nextStep ? `Next step: ${i.nextStep}` : null);
      await tx`insert into lease_stage_events (lease_id, company_id, stage, note, actor_id) values (${i.id}, ${l.companyId}, ${i.stage}, ${note}, ${ctx.userId})`;

      // A next step with a date is a deadline like any other: one open task per
      // mine carries it, so reminders and escalation apply. Saving again updates it.
      const key = `lease-step:${i.id}`;
      const [open] = await tx`select id from tasks where source_key = ${key} and status in ('open','in_progress')`;
      if (i.nextStep && i.nextStepDue) {
        const title = `${l.name}: ${i.nextStep}`.slice(0, 200);
        const dueAt = new Date(`${i.nextStepDue}T12:00:00Z`); // 17:00 Pakistan time
        if (open) {
          await tx`update tasks set title = ${title}, due_at = ${dueAt}, escalation_level = 0 where id = ${open.id}`;
        } else {
          await tx`update tasks set source_key = null where source_key = ${key}`; // free the key held by a closed one
          const [s] = await tx`select value from settings where key = 'compliance.default_owner'`;
          await createTask(tx, ctx, {
            title, kind: "action", priority: "high", ownerId: (s?.value as string) ?? ctx.userId!, dueAt,
            companyId: l.companyId, leaseId: i.id, requiresProof: true, source: "lease", sourceKey: key,
          });
        }
      } else if (open) {
        await tx`update tasks set status = 'cancelled' where id = ${open.id}`;
        await tx`insert into task_events (task_id, company_id, actor_id, type, note) values (${open.id}, ${l.companyId}, ${ctx.userId}, 'cancelled', 'Next step cleared on the mine page')`;
      }
      await audit(tx, ctx, "lease.stage", "lease", i.id, { from: l.stage, to: i.stage, nextStepDue: i.nextStepDue ?? null }, l.companyId);
    });
    revalidatePath(`/leases/${i.id}`);
    revalidatePath("/leases");
    revalidatePath("/");
    return ok("Progress updated.");
  });
}
