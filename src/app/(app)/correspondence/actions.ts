"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action";
import { formObject, guard, UserError } from "@/server/action";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { createDocument, readUpload } from "@/server/services/documents";
import { notifyRoles } from "@/server/services/notify";
import { createTask } from "@/server/services/tasks";

export async function uploadLetter(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return guard(async () => {
    const { ctx } = await requireUser("correspondence.manage");
    const meta = z
      .object({
        companyId: z.string().uuid().optional(),
        receivedVia: z.enum(["post", "whatsapp", "email", "hand", "portal"]),
        receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        subject: z.string().max(300).optional(),
      })
      .parse(formObject(fd));
    const upload = await readUpload(fd.get("file") as File | null);

    const id = await withCtx(ctx, async (tx) => {
      const docId = await createDocument(tx, ctx, upload, {
        title: meta.subject ? `Letter — ${meta.subject}` : `Letter received ${meta.receivedOn}`,
        category: "correspondence",
        confidentiality: "internal",
        companyId: meta.companyId ?? null,
      });
      const [c] = await tx`
        insert into correspondence ${tx({
          companyId: meta.companyId ?? null,
          subject: meta.subject ?? "Reading letter…",
          receivedVia: meta.receivedVia,
          receivedAt: new Date(`${meta.receivedOn}T12:00:00+05:00`),
          documentId: docId,
          status: "triage",
          createdBy: ctx.userId,
        })}
        returning id, ref`;
      await tx`update documents set correspondence_id = ${c.id} where id = ${docId}`;
      await tx`insert into jobs (kind, payload) values ('letter.read', ${tx.json({ correspondenceId: c.id })})`;
      await audit(tx, ctx, "letter.received", "correspondence", c.id, { ref: c.ref, via: meta.receivedVia }, meta.companyId ?? null);
      return c.id as string;
    });
    revalidatePath("/correspondence");
    return ok("Letter saved. Reading it now…", { id });
  });
}

const Action = z.object({
  title: z.string().min(3).max(200),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Every action needs a due date"),
  ownerId: z.string().uuid("Every action needs an owner"),
  kind: z.enum(["action", "committee", "submission", "payment", "renewal", "filing", "followup", "inspection"]),
});

const Confirm = z.object({
  id: z.string().uuid(),
  subject: z.string().min(3, "Add a subject").max(300),
  authorityId: z.string().uuid().optional(),
  theirRef: z.string().max(120).optional(),
  letterDate: z.string().optional(),
  summary: z.string().max(2000).optional(),
  companyId: z.string().uuid().optional(),
  leaseId: z.string().uuid().optional(),
  priority: z.enum(["normal", "high", "critical"]),
  actions: z.array(Action).min(1, "Add at least one action, or archive the letter if nothing is needed"),
});

/** The one-click confirm: the admin checks what the reader found, then tasks are created. */
export async function confirmLetter(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("correspondence.manage");
    const o = formObject(fd);
    const count = Number(o.actionCount ?? 0);
    const actions = Array.from({ length: count }, (_, i) => ({
      title: o[`a${i}_title`],
      dueDate: o[`a${i}_due`],
      ownerId: o[`a${i}_owner`],
      kind: o[`a${i}_kind`],
    })).filter((a) => a.title);
    const i = Confirm.parse({ ...o, actions });

    await withCtx(ctx, async (tx) => {
      const [c] = await tx`
        update correspondence set subject = ${i.subject}, authority_id = ${i.authorityId ?? null}, their_ref = ${i.theirRef ?? null},
          letter_date = ${i.letterDate || null}, summary = ${i.summary ?? null}, company_id = ${i.companyId ?? null},
          lease_id = ${i.leaseId ?? null}, status = 'open'
        where id = ${i.id} and status = 'triage' returning id, ref, document_id`;
      if (!c) throw new UserError("This letter was already confirmed.");
      await tx`update documents set company_id = ${i.companyId ?? null}, lease_id = ${i.leaseId ?? null}, title = ${`Letter ${c.ref} — ${i.subject}`.slice(0, 200)} where id = ${c.documentId}`;

      for (const a of i.actions) {
        await createTask(tx, ctx, {
          title: a.title,
          kind: a.kind,
          priority: a.kind === "committee" ? "critical" : i.priority,
          ownerId: a.ownerId,
          dueAt: new Date(`${a.dueDate}T17:00:00+05:00`),
          companyId: i.companyId ?? null,
          correspondenceId: c.id,
          leaseId: i.leaseId ?? null,
          source: "ai",
        });
      }
      await audit(tx, ctx, "letter.confirmed", "correspondence", c.id, { actions: i.actions.length }, i.companyId ?? null);

      const [auth] = i.authorityId ? await tx`select short_name, name from authorities where id = ${i.authorityId}` : [null];
      const committee = i.actions.find((a) => a.kind === "committee");
      await notifyRoles(tx, ["ceo"], {
        kind: "letter.new",
        title: committee ? `Committee date: ${i.subject}` : `New government letter: ${i.subject}`,
        body: `${c.ref}${auth ? ` from ${auth.shortName ?? auth.name}` : ""}. ${i.actions.length} action(s) assigned; first due ${i.actions.map((a) => a.dueDate).sort()[0]}.`,
        link: `/correspondence/${c.id}`,
        dedupe: c.id,
        channels: ["in_app", "whatsapp"],
      });
    });
    revalidatePath("/", "layout");
    return ok("Confirmed. Owners have their tasks and reminders are scheduled.");
  });
}

export async function archiveLetter(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("correspondence.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    await withCtx(ctx, async (tx) => {
      await tx`update correspondence set status = 'archived', subject = case when subject = 'Reading letter…' then 'Filed without action' else subject end where id = ${id}`;
      await audit(tx, ctx, "letter.archived", "correspondence", id);
    });
    revalidatePath("/", "layout");
    return ok("Filed. No action needed.");
  });
}

export async function rereadLetter(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("correspondence.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    await withCtx(ctx, (tx) => tx`insert into jobs (kind, payload) values ('letter.read', ${tx.json({ correspondenceId: id })})`);
    return ok("Reading the letter again…");
  });
}
