"use server";

import ExcelJS from "exceljs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action";
import { formObject, guard, UserError } from "@/server/action";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";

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
