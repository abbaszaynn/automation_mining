import { formatDate } from "@/lib/utils";
import { findGrant, watermarkPdf } from "@/server/services/dataroom";
import { fileCsp, getFile } from "@/server/storage";

/**
 * The document behind a data-room link, watermarked with the recipient.
 * Views are counted by the viewer page; this only serves while the grant
 * is live and has been opened at least once.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const grant = await findGrant(token);
  if (!grant || grant.views === 0 || grant.views > grant.maxViews) return new Response("Not found", { status: 404 });

  const raw = await getFile(grant.storageKey);
  const body =
    grant.mime === "application/pdf"
      ? await watermarkPdf(raw, `CONFIDENTIAL · Prepared for ${grant.leadName}${grant.entity ? `, ${grant.entity}` : ""} · ${formatDate(new Date(), true)}`)
      : new Uint8Array(raw);

  return new Response(body as BodyInit, {
    headers: {
      "Content-Type": grant.mime,
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": fileCsp(grant.mime),
      "X-Frame-Options": "SAMEORIGIN",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
}
