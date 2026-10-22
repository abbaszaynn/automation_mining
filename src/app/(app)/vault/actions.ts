"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action";
import { formObject, guard, UserError } from "@/server/action";
import { extractText } from "@/server/ai/reader";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { addVersion, CATEGORIES, createDocument, readUpload } from "@/server/services/documents";

const Meta = z.object({
  title: z.string().trim().min(2, "Give the document a title").max(200),
  category: z.enum(CATEGORIES),
  confidentiality: z.enum(["public", "internal", "confidential", "restricted"]),
  companyId: z.string().uuid().optional(),
  leaseId: z.string().uuid().optional(),
  tags: z.string().max(300).optional(),
});

const tagList = (s?: string) => (s ?? "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12);

export async function uploadDocument(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return guard(async () => {
    const { session, ctx } = await requireUser("vault.manage");
    const m = Meta.parse(formObject(fd));
    if (m.confidentiality === "restricted" && !["ceo", "admin"].includes(session.user.role)) {
      throw new UserError("Only the CEO or an administrator can file restricted documents.");
    }
    const upload = await readUpload(fd.get("file") as File | null);
    // Text layer for search. Images are OCR'd later by the worker if needed.
    const text = upload.mime === "application/pdf" || upload.mime === "text/plain" ? await extractText(upload.data, upload.mime, { ocr: false }).catch(() => "") : "";
    const id = await withCtx(ctx, (tx) =>
      createDocument(tx, ctx, upload, {
        title: m.title,
        category: m.category,
        confidentiality: m.confidentiality,
        companyId: m.companyId ?? null,
        leaseId: m.leaseId ?? null,
        tags: tagList(m.tags),
        ocrText: text.slice(0, 50000) || null,
      })
    );
    revalidatePath("/vault");
    return ok("Filed in the vault, encrypted.", { id });
  });
}

export async function updateDocumentMeta(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { session, ctx } = await requireUser("vault.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const m = Meta.parse(formObject(fd));
    if (m.confidentiality === "restricted" && !["ceo", "admin"].includes(session.user.role)) {
      throw new UserError("Only the CEO or an administrator can mark documents restricted.");
    }
    await withCtx(ctx, async (tx) => {
      const [before] = await tx`select confidentiality from documents where id = ${id}`;
      if (!before) throw new UserError("Document not found.");
      await tx`
        update documents set title = ${m.title}, category = ${m.category}, confidentiality = ${m.confidentiality},
          company_id = ${m.companyId ?? null}, lease_id = ${m.leaseId ?? null}, tags = ${tagList(m.tags)}
        where id = ${id}`;
      await audit(tx, ctx, "document.updated", "document", id, { confidentiality: { from: before.confidentiality, to: m.confidentiality } }, m.companyId ?? null);
    });
    revalidatePath(`/vault/${id}`);
    return ok("Saved.");
  });
}

export async function uploadVersion(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("vault.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const note = ((fd.get("note") as string) || "").trim() || null;
    const upload = await readUpload(fd.get("file") as File | null);
    const v = await withCtx(ctx, (tx) => addVersion(tx, ctx, id, upload, note));
    revalidatePath(`/vault/${id}`);
    return ok(`Version ${v} uploaded. Earlier versions are kept.`);
  });
}

export async function archiveDocument(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("vault.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    await withCtx(ctx, async (tx) => {
      // Soft delete: records are never physically destroyed from the app.
      const [d] = await tx`update documents set deleted_at = now() where id = ${id} and deleted_at is null returning company_id`;
      if (!d) throw new UserError("Already removed.");
      await audit(tx, ctx, "document.archived", "document", id, {}, d.companyId);
    });
    revalidatePath("/vault");
    return ok("Removed from the vault. An administrator can restore it from the audit trail.");
  });
}
