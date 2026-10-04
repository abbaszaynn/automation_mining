"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action";
import { guard, UserError } from "@/server/action";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { grantDataRoom } from "@/server/services/leads";
import { notify } from "@/server/services/notify";

const Decide = z.object({
  id: z.string().uuid(),
  decision: z.enum(["approved", "rejected"]),
  note: z.string().max(1000).optional(),
});

export async function decideApproval(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("approvals.decide");
    const input = Decide.parse({ id: fd.get("id"), decision: fd.get("decision"), note: fd.get("note") || undefined });

    const message = await withCtx(ctx, async (tx) => {
      const [a] = await tx`select * from approvals where id = ${input.id} for update`;
      if (!a) throw new UserError("Approval not found.");
      if (a.status !== "pending") throw new UserError("This was already decided.");
      await tx`update approvals set status = ${input.decision}, decided_by = ${ctx.userId}, decided_at = now(), decision_note = ${input.note ?? null} where id = ${a.id}`;
      await audit(tx, ctx, `approval.${input.decision}`, "approval", a.id, { kind: a.kind, title: a.title, note: input.note }, a.companyId);

      let extra = "";
      if (input.decision === "approved" && a.kind === "data_room") {
        const p = a.payload as { leadId: string; documentId: string; days: number; maxViews: number };
        await grantDataRoom(tx, ctx, { leadId: p.leadId, documentId: p.documentId, days: p.days, maxViews: p.maxViews });
        extra = " The data room link is on the lead.";
        if (a.requestedBy) {
          await notify(tx, a.requestedBy, {
            kind: "approval.decided",
            title: `Approved: ${a.title}`,
            body: "The CEO approved sharing this document. Copy the link from the lead's data room section.",
            link: `/leads/${p.leadId}`,
          });
        }
      } else if (a.requestedBy) {
        await notify(tx, a.requestedBy, {
          kind: "approval.decided",
          title: `${input.decision === "approved" ? "Approved" : "Not approved"}: ${a.title}`,
          body: input.note ?? (input.decision === "approved" ? "Go ahead." : "Speak to the CEO for details."),
          link: "/approvals",
        });
      }
      return `${input.decision === "approved" ? "Approved" : "Rejected"}.${extra}`;
    });
    revalidatePath("/", "layout");
    return ok(message);
  });
}
