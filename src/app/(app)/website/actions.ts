"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action";
import { slugify } from "@/lib/utils";
import { guard, UserError } from "@/server/action";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { env } from "@/server/env";
import { CMS_TYPES, publish, restoreRevision, revalidateWebsite, saveDraft, schedule, unpublish, type CmsType } from "@/server/services/cms";
import { createDocument, readUpload } from "@/server/services/documents";

const FIELDS: Record<CmsType, string[]> = {
  news: ["excerpt", "content", "imageUrl", "publishDate", "companyId"],
  gallery: ["url", "description", "companyName", "mineral", "properties", "site"],
  document: ["docType", "url", "companyId", "access"],
  faq: ["answer", "category"],
  director: ["role", "bio", "photoUrl", "motto"],
  announcement: ["text", "link", "until"],
  setting: ["value"],
};

/** Save, and optionally publish in the same click. */
export async function saveEntry(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return guard(async () => {
    const { ctx } = await requireUser("website.manage");
    const type = z.enum(CMS_TYPES).parse(fd.get("type"));
    const id = (fd.get("id") as string) || undefined;
    const title = z.string().trim().min(2, "Add a title").max(300).parse(fd.get("title"));
    const slug = slugify(((fd.get("slug") as string) || title).trim()) || slugify(title);
    const sortOrder = Number(fd.get("sortOrder") ?? 0) || 0;
    const intent = fd.get("intent") as string;
    const data: Record<string, unknown> = {};
    for (const f of FIELDS[type]) {
      const v = (fd.get(f) as string | null)?.trim();
      if (v !== undefined && v !== null && v !== "") data[f] = v;
    }

    const saved = await withCtx(ctx, async (tx) => {
      const entryId = await saveDraft(tx, ctx, { id, type, slug, title, data, sortOrder });
      if (intent === "publish") await publish(tx, ctx, entryId);
      if (intent === "schedule") {
        const at = new Date(`${fd.get("scheduleAt")}:00+05:00`);
        if (Number.isNaN(at.getTime())) throw new UserError("Choose when to publish.");
        await schedule(tx, ctx, entryId, at);
      }
      return entryId;
    });

    let message = "Draft saved. The website still shows the previous version.";
    if (intent === "publish") {
      const live = await revalidateWebsite([type]);
      message = live ? "Published. The website has refreshed." : "Published. The website picks it up within five minutes.";
    } else if (intent === "schedule") {
      message = "Scheduled. It goes live automatically.";
    }
    revalidatePath("/website", "layout");
    return ok(message, { id: saved });
  });
}

export async function unpublishEntry(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("website.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const type = await withCtx(ctx, (tx) => unpublish(tx, ctx, id));
    await revalidateWebsite([type]);
    revalidatePath("/website", "layout");
    return ok("Taken off the website.");
  });
}

export async function restoreEntry(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("website.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const rev = z.coerce.number().int().parse(fd.get("revisionId"));
    await withCtx(ctx, (tx) => restoreRevision(tx, ctx, id, rev));
    revalidatePath("/website", "layout");
    return ok("Old version restored as the draft. Publish it to put it live.");
  });
}

/** Image for the website: stored in the vault as "public" and served by the media endpoint. */
export async function uploadSiteImage(fd: FormData): Promise<ActionResult<{ url: string }>> {
  return guard(async () => {
    const { ctx } = await requireUser("website.manage");
    const upload = await readUpload(fd.get("file") as File | null);
    if (!upload.mime.startsWith("image/")) throw new UserError("Upload a JPG, PNG or WebP image.");
    const id = await withCtx(ctx, (tx) =>
      createDocument(tx, ctx, upload, { title: `Website image — ${upload.filename}`, category: "photo", confidentiality: "public", companyId: null, tags: ["website"] })
    );
    return ok("Image uploaded.", { url: `${env.appUrl}/api/public/v1/media/${id}` });
  });
}

export async function refreshWebsite(): Promise<ActionResult> {
  return guard(async () => {
    await requireUser("website.manage");
    const live = await revalidateWebsite([...CMS_TYPES]);
    if (!live) throw new UserError("The website did not answer. Check WEBSITE_REVALIDATE_URL and the shared secret.");
    return ok("Website refreshed.");
  });
}
