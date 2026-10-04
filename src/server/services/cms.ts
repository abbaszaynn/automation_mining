import { z } from "zod";
import { UserError } from "../action";
import { audit } from "../audit";
import type { Ctx, Tx } from "../db";
import { env } from "../env";

/**
 * Website content types. Field shapes mirror the gbmines.com TypeScript types
 * (NewsArticle, GalleryImage, Document…) so the site can swap its hardcoded
 * arrays for this API without changing any component.
 */
export const CMS_TYPES = ["news", "gallery", "document", "faq", "director", "announcement", "setting"] as const;
export type CmsType = (typeof CMS_TYPES)[number];

/**
 * Types gbmines.com currently renders from this API. The others are stored
 * and versioned here, and switch on once the matching website component reads
 * them (see docs/website-integration.md).
 */
export const WEBSITE_READS: CmsType[] = ["news", "gallery", "document", "faq"];

export const CMS_TYPE_LABEL: Record<CmsType, { one: string; many: string; hint: string }> = {
  news: { one: "Article", many: "News & insights", hint: "Articles on /news" },
  gallery: { one: "Photo", many: "Gallery", hint: "Specimen and site photos on /gallery" },
  document: { one: "Document", many: "Public documents", hint: "Rows in the /documents vault table" },
  faq: { one: "Question", many: "FAQ", hint: "Questions and answers on /faq" },
  director: { one: "Director", many: "Leadership", hint: "Directors shown on /about" },
  announcement: { one: "Announcement", many: "Announcements", hint: "A banner across the top of the site" },
  setting: { one: "Setting", many: "Contact details", hint: "Phone, email and address used site-wide" },
};

const url = z
  .string()
  .trim()
  .refine((v) => v === "" || v === "#" || v.startsWith("/") || /^https:\/\//.test(v), "Use a site path (/images/…) or an https:// link");

export const CMS_SCHEMAS: Record<CmsType, z.ZodType<Record<string, unknown>>> = {
  news: z.object({
    excerpt: z.string().trim().min(10, "Write a one or two sentence excerpt").max(400),
    content: z.string().trim().min(40, "The article needs a body"),
    imageUrl: url,
    publishDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date"),
    companyId: z.string().trim().optional(),
  }),
  gallery: z.object({
    url: url.refine((v) => v.length > 1, "Add the image path"),
    description: z.string().trim().max(600).default(""),
    companyName: z.string().trim().min(1, "Which company holds this site?"),
    mineral: z.string().trim().optional(),
    properties: z.string().trim().optional(),
    site: z.string().trim().optional(),
  }),
  document: z.object({
    docType: z.enum(["Geological Report", "License", "Concession Paper", "Financial Summary", "Map", "Investor Report"]),
    url: url,
    companyId: z.string().trim().optional(),
    access: z.enum(["download", "view", "request"]),
  }),
  faq: z.object({
    answer: z.string().trim().min(10, "Write the answer"),
    category: z.string().trim().default("General"),
  }),
  director: z.object({
    role: z.string().trim().min(2, "Add the role"),
    bio: z.string().trim().default(""),
    photoUrl: url,
    motto: z.string().trim().optional(),
  }),
  announcement: z.object({
    text: z.string().trim().min(5).max(160, "Keep it under 160 characters"),
    link: url.optional(),
    until: z.string().optional(),
  }),
  setting: z.object({
    value: z.string().trim().min(1, "Enter a value"),
  }),
};

export async function saveDraft(
  tx: Tx,
  ctx: Ctx,
  p: { id?: string; type: CmsType; slug: string; title: string; data: Record<string, unknown>; sortOrder?: number }
) {
  const data = CMS_SCHEMAS[p.type].parse(p.data);
  if (p.id) {
    const [row] = await tx`
      update cms_entries set title = ${p.title}, slug = ${p.slug}, data = ${tx.json(data as never)},
        sort_order = ${p.sortOrder ?? 0}, version = version + 1, updated_by = ${ctx.userId},
        status = case when status = 'archived' then 'draft' else status end
      where id = ${p.id} returning id, version`;
    if (!row) throw new UserError("Entry not found.");
    await tx`insert into cms_revisions (entry_id, version, title, data, action, author_id) values (${row.id}, ${row.version}, ${p.title}, ${tx.json(data as never)}, 'edit', ${ctx.userId})`;
    await audit(tx, ctx, "cms.edited", "cms_entry", row.id, { type: p.type, slug: p.slug });
    return row.id as string;
  }
  const [row] = await tx`
    insert into cms_entries ${tx({ type: p.type, slug: p.slug, title: p.title, data: tx.json(data as never), sortOrder: p.sortOrder ?? 0, updatedBy: ctx.userId })}
    returning id, version`;
  await tx`insert into cms_revisions (entry_id, version, title, data, action, author_id) values (${row.id}, 1, ${p.title}, ${tx.json(data as never)}, 'create', ${ctx.userId})`;
  await audit(tx, ctx, "cms.created", "cms_entry", row.id, { type: p.type, slug: p.slug });
  return row.id as string;
}

/** Copies the working draft to the live version the website reads. */
export async function publish(tx: Tx, ctx: Ctx, id: string) {
  const [row] = await tx`
    update cms_entries set status = 'published', published_data = data || jsonb_build_object('title', title),
      published_at = coalesce(published_at, now()), scheduled_for = null, updated_by = ${ctx.userId}
    where id = ${id} returning type, slug, version, title, data`;
  if (!row) throw new UserError("Entry not found.");
  await tx`insert into cms_revisions (entry_id, version, title, data, action, author_id) values (${id}, ${row.version}, ${row.title}, ${tx.json(row.data)}, 'publish', ${ctx.userId})`;
  await audit(tx, ctx, "cms.published", "cms_entry", id, { type: row.type, slug: row.slug });
  return row.type as CmsType;
}

export async function schedule(tx: Tx, ctx: Ctx, id: string, at: Date) {
  if (at.getTime() < Date.now() + 60_000) throw new UserError("Pick a time at least a minute from now.");
  const [row] = await tx`update cms_entries set status = 'scheduled', scheduled_for = ${at} where id = ${id} returning type`;
  if (!row) throw new UserError("Entry not found.");
  await audit(tx, ctx, "cms.scheduled", "cms_entry", id, { at });
}

export async function unpublish(tx: Tx, ctx: Ctx, id: string) {
  const [row] = await tx`update cms_entries set status = 'archived', scheduled_for = null where id = ${id} returning type, slug`;
  if (!row) throw new UserError("Entry not found.");
  await audit(tx, ctx, "cms.unpublished", "cms_entry", id, { type: row.type, slug: row.slug });
  return row.type as CmsType;
}

export async function restoreRevision(tx: Tx, ctx: Ctx, id: string, revisionId: number) {
  const [rev] = await tx`select title, data, version from cms_revisions where id = ${revisionId} and entry_id = ${id}`;
  if (!rev) throw new UserError("Revision not found.");
  const [row] = await tx`update cms_entries set title = ${rev.title}, data = ${tx.json(rev.data)}, version = version + 1 where id = ${id} returning version`;
  await tx`insert into cms_revisions (entry_id, version, title, data, action, author_id) values (${id}, ${row.version}, ${rev.title}, ${tx.json(rev.data)}, ${`restore v${rev.version}`}, ${ctx.userId})`;
  await audit(tx, ctx, "cms.restored", "cms_entry", id, { fromVersion: rev.version });
}

/**
 * Ask gbmines.com to refresh the pages that show this content type. Failure
 * is not fatal: the site also revalidates on its own every few minutes.
 */
export async function revalidateWebsite(types: CmsType[]): Promise<boolean> {
  if (!env.websiteRevalidateUrl || !env.websiteRevalidateSecret) return false;
  try {
    const res = await fetch(env.websiteRevalidateUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.websiteRevalidateSecret}` },
      body: JSON.stringify({ tags: types.map((t) => `cms:${t}`) }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch (err) {
    console.warn("[cms] website revalidation failed:", (err as Error).message);
    return false;
  }
}
