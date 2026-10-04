import { NextResponse } from "next/server";
import { asSystem } from "@/server/db";
import { checkApiKey } from "@/server/services/api-keys";
import { CMS_TYPES, type CmsType } from "@/server/services/cms";

/**
 * Published website content, for gbmines.com to render. Only the published
 * snapshot is ever returned; drafts and scheduled edits stay private.
 *   GET /api/public/v1/content?type=news
 */
export async function GET(req: Request) {
  const site = await checkApiKey(req, "content:read");
  if (!site) return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });

  const type = new URL(req.url).searchParams.get("type") as CmsType | null;
  if (!type || !CMS_TYPES.includes(type)) {
    return NextResponse.json({ ok: false, error: `type must be one of ${CMS_TYPES.join(", ")}` }, { status: 400 });
  }

  const rows = await asSystem(
    (tx) => tx`
      select slug, published_data, published_at, sort_order from cms_entries
      where type = ${type} and status = 'published' and published_data is not null
      order by sort_order, published_at desc`
  );

  // Stored keys already match the website's TypeScript types (imageUrl,
  // publishDate…), so items drop straight into its components.
  const items = rows.map((r) => ({ id: r.slug, ...(r.publishedData as object), publishedAt: r.publishedAt }));
  return NextResponse.json({ ok: true, type, items, generatedAt: new Date().toISOString() });
}
