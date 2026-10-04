"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action";
import { formObject, guard, UserError } from "@/server/action";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { grantDataRoom, moveStage, scoreLead, STAGES, upsertLead } from "@/server/services/leads";

const opt = z.string().trim().max(400).optional();

const LeadForm = z.object({
  kind: z.enum(["investor", "buyer", "partner", "general"]),
  name: z.string().trim().min(2, "Add the contact's name").max(160),
  entity: opt,
  email: z.string().trim().email("Check the email address").max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  country: z.string().trim().max(100).optional(),
  interestedSites: opt,
  message: z.string().trim().max(5000).optional(),
  source: z.enum(["manual", "whatsapp", "referral", "event"]),
  estValueUsd: z.coerce.number().min(0).max(1e11).optional(),
});

export async function createLeadAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return guard(async () => {
    const { ctx } = await requireUser("leads.manage");
    const i = LeadForm.parse(formObject(fd));
    const r = await withCtx(ctx, (tx) => upsertLead(tx, ctx, { ...i, ownerId: ctx.userId }));
    revalidatePath("/leads");
    return ok(r.duplicate ? `Already on file as ${r.ref}; the note was added there.` : `Lead ${r.ref} added.`, { id: r.id });
  });
}

export async function updateLeadAction(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("leads.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const i = LeadForm.omit({ source: true }).parse(formObject(fd));
    await withCtx(ctx, async (tx) => {
      const { score } = scoreLead(i);
      const [r] = await tx`
        update leads set kind = ${i.kind}, name = ${i.name}, entity = ${i.entity ?? null}, email = ${i.email?.toLowerCase() ?? null},
          phone = ${i.phone ?? null}, country = ${i.country ?? null}, interested_sites = ${i.interestedSites ?? null},
          message = ${i.message ?? null}, est_value_usd = ${i.estValueUsd ?? null}, score = ${score}
        where id = ${id} returning id`;
      if (!r) throw new UserError("Lead not found.");
      await audit(tx, ctx, "lead.updated", "lead", id);
    });
    revalidatePath(`/leads/${id}`);
    return ok("Saved.");
  });
}

export async function moveStageAction(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("leads.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const stage = z.enum(STAGES).parse(fd.get("stage"));
    const note = ((fd.get("note") as string) || "").trim() || null;
    await withCtx(ctx, (tx) => moveStage(tx, ctx, id, stage, note));
    revalidatePath("/", "layout");
    return ok("Stage updated.");
  });
}

export async function logActivity(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("leads.manage");
    const i = z
      .object({
        id: z.string().uuid(),
        type: z.enum(["note", "call", "email", "meeting"]),
        body: z.string().trim().min(2, "Write what happened").max(4000),
        followup: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      })
      .parse(formObject(fd));
    await withCtx(ctx, async (tx) => {
      const [l] = await tx`select company_id from leads where id = ${i.id}`;
      if (!l) throw new UserError("Lead not found.");
      await tx`insert into lead_activities (lead_id, company_id, actor_id, type, body) values (${i.id}, ${l.companyId}, ${ctx.userId}, ${i.type}, ${i.body})`;
      await tx`
        update leads set
          last_contacted_at = case when ${i.type} in ('call','email','meeting') then now() else last_contacted_at end,
          next_followup_at = ${i.followup ? new Date(`${i.followup}T10:00:00+05:00`) : null},
          stage = case when stage = 'new' and ${i.type} in ('call','email','meeting') then 'qualified' else stage end
        where id = ${i.id}`;
    });
    revalidatePath(`/leads/${i.id}`);
    return ok(i.followup ? "Logged. You'll be reminded on the follow-up date." : "Logged.");
  });
}

export async function assignLeadAction(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("leads.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const ownerId = z.string().uuid().parse(fd.get("ownerId"));
    await withCtx(ctx, async (tx) => {
      const [u] = await tx`select name from users where id = ${ownerId}`;
      await tx`update leads set owner_id = ${ownerId} where id = ${id}`;
      await tx`insert into lead_activities (lead_id, actor_id, type, body) values (${id}, ${ctx.userId}, 'assign', ${`Assigned to ${u?.name}`})`;
      await audit(tx, ctx, "lead.assigned", "lead", id, { ownerId });
    });
    revalidatePath(`/leads/${id}`);
    return ok("Owner changed.");
  });
}

/**
 * Share a vault document. Restricted documents go to the CEO for approval
 * instead of being shared directly.
 */
export async function shareDocumentAction(fd: FormData): Promise<ActionResult<{ url?: string }>> {
  return guard(async () => {
    const { session, ctx } = await requireUser("leads.manage");
    const i = z
      .object({
        id: z.string().uuid(),
        documentId: z.string().uuid("Choose a document"),
        days: z.coerce.number().int().min(1).max(60),
        maxViews: z.coerce.number().int().min(1).max(100),
        message: z.string().max(500).optional(),
      })
      .parse(formObject(fd));

    const out = await withCtx(ctx, async (tx) => {
      const [doc] = await tx`select title, confidentiality, company_id from documents where id = ${i.documentId}`;
      if (!doc) throw new UserError("Document not found.");
      const exec = session.user.role === "ceo" || session.user.role === "admin";
      if (doc.confidentiality === "restricted" && !exec) {
        const [lead] = await tx`select name, entity from leads where id = ${i.id}`;
        await tx`
          insert into approvals ${tx({
            companyId: doc.companyId,
            kind: "data_room",
            title: `Share "${doc.title}" with ${lead.entity ?? lead.name}`,
            detail: i.message ?? "Restricted document requested for the data room.",
            payload: tx.json({ leadId: i.id, documentId: i.documentId, days: i.days, maxViews: i.maxViews } as never),
            requestedBy: ctx.userId,
          })}`;
        return { pending: true as const };
      }
      const g = await grantDataRoom(tx, ctx, { leadId: i.id, documentId: i.documentId, days: i.days, maxViews: i.maxViews, message: i.message });
      return { pending: false as const, url: g.url };
    });
    revalidatePath("/", "layout");
    return out.pending
      ? ok("This document is restricted, so the CEO has been asked to approve sharing it.")
      : ok("Link created. Copy it from the data room list and send it to the investor.", { url: out.url });
  });
}

export async function revokeGrantAction(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("leads.manage");
    const id = z.string().uuid().parse(fd.get("grantId"));
    await withCtx(ctx, async (tx) => {
      const [g] = await tx`update data_room_grants set revoked_at = now() where id = ${id} and revoked_at is null returning lead_id, document_id`;
      if (!g) throw new UserError("Already revoked.");
      await tx`insert into lead_activities (lead_id, actor_id, type, body) values (${g.leadId}, ${ctx.userId}, 'data_room', 'Data room link revoked.')`;
      await audit(tx, ctx, "dataroom.revoked", "document", g.documentId, { grantId: id });
    });
    revalidatePath("/leads");
    return ok("Link revoked. It stops working immediately.");
  });
}
