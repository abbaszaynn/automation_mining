"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action";
import { ENTRY_TYPES } from "@/lib/projects";
import { formObject, guard, UserError } from "@/server/action";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";

const num = z.coerce.number().min(0).max(1e12).optional();

const Entry = z.object({
  projectId: z.string().uuid(),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date"),
  category: z.enum(Object.keys(ENTRY_TYPES) as [string, ...string[]]),
  description: z.string().trim().max(1000).optional(),
  quantity: num,
  unit: z.string().max(20).optional(),
  rate: num,
  amount: num,
  mineral: z.string().trim().max(80).optional(),
  party: z.string().trim().max(200).optional(),
});

/** Record one thing that happened on site. Priced costs are worked out here, not typed. */
export async function addProjectEntry(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("projects.manage");
    const i = Entry.parse(formObject(fd));
    const t = ENTRY_TYPES[i.category];
    if (i.entryDate > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) throw new UserError("The date can't be in the future.");
    if (t.qty && i.quantity === undefined && i.category !== "dispatch") throw new UserError(`Enter the ${t.qty.toLowerCase()}.`);
    if (t.group === "production" && !i.quantity) throw new UserError("Enter the quantity.");
    if (t.mineral && !i.mineral) throw new UserError("Enter which mineral.");
    if (t.rate && i.rate === undefined) throw new UserError(`Enter the ${t.rate.split(" (")[0].toLowerCase()}.`);
    if (t.amount && !t.amount.includes("optional") && !i.amount) throw new UserError("Enter the amount.");
    if (i.category === "note" && !i.description) throw new UserError("Write the note.");

    const amount = t.rate ? Math.round((i.quantity ?? 0) * (i.rate ?? 0) * 100) / 100 : i.amount ?? null;
    await withCtx(ctx, async (tx) => {
      const [p] = await tx`select id, company_id, name from projects where id = ${i.projectId}`;
      if (!p) throw new UserError("Project not found.");
      const [row] = await tx`
        insert into project_entries ${tx({
          projectId: p.id, companyId: p.companyId, entryDate: i.entryDate, category: i.category,
          description: i.description ?? null, quantity: i.quantity ?? null, unit: t.units ? (i.unit ?? t.units[0]) : null,
          rate: t.rate ? i.rate ?? null : null, amount, mineral: t.mineral ? i.mineral ?? null : null,
          party: i.party ?? null, createdBy: ctx.userId,
        })} returning id`;
      await audit(tx, ctx, "project.entry", "project", p.id, { entry: row.id, category: i.category, date: i.entryDate, quantity: i.quantity ?? null, amount }, p.companyId);
    });
    revalidatePath(`/projects/${i.projectId}`);
    revalidatePath("/projects");
    return ok(`${t.label} recorded.`);
  });
}

/** Entries are never deleted: a wrong one is voided, with the reason, and stays visible. */
export async function voidProjectEntry(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("projects.manage");
    const id = z.coerce.number().int().positive().parse(fd.get("id"));
    const reason = z.string().trim().min(3, "Say why it is being voided").max(300).parse(fd.get("reason"));
    const projectId = await withCtx(ctx, async (tx) => {
      const [e] = await tx`select id, project_id, company_id, voided_at from project_entries where id = ${id}`;
      if (!e) throw new UserError("Entry not found.");
      if (e.voidedAt) throw new UserError("Already voided.");
      await tx`update project_entries set voided_at = now(), void_reason = ${reason} where id = ${id}`;
      await audit(tx, ctx, "project.entry_voided", "project", e.projectId, { entry: id, reason }, e.companyId);
      return e.projectId as string;
    });
    revalidatePath(`/projects/${projectId}`);
    return ok("Entry voided. It stays in the ledger, struck through.");
  });
}

const ProjectForm = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(3).max(160),
  companyId: z.string().uuid("Choose the company"),
  leaseId: z.string().uuid().optional(),
  status: z.enum(["planning", "active", "paused", "closed"]),
  directorId: z.string().uuid().optional(),
  startedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  budget: num,
  description: z.string().trim().max(2000).optional(),
  zirconixProjectId: z.string().uuid().optional(),
});

export async function saveProject(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return guard(async () => {
    const { ctx } = await requireUser("projects.manage");
    const i = ProjectForm.parse(formObject(fd));
    const row = {
      name: i.name, companyId: i.companyId, leaseId: i.leaseId ?? null, status: i.status, directorId: i.directorId ?? null,
      startedOn: i.startedOn ?? null, budget: i.budget ?? null, description: i.description ?? null,
      // The link is only offered while Zirconix is connected; otherwise leave it as it is.
      ...(fd.has("zirconixProjectId") ? { zirconixProjectId: i.zirconixProjectId ?? null } : {}),
    };
    const id = await withCtx(ctx, async (tx) => {
      if (i.id) {
        await tx`update projects set ${tx(row)} where id = ${i.id}`;
        await audit(tx, ctx, "project.updated", "project", i.id, row, i.companyId);
        return i.id;
      }
      const [p] = await tx`insert into projects ${tx(row)} returning id`;
      await audit(tx, ctx, "project.created", "project", p.id, row, i.companyId);
      return p.id as string;
    });
    revalidatePath("/projects");
    revalidatePath(`/projects/${id}`);
    return ok(i.id ? "Project updated." : "Project created.", { id });
  });
}
