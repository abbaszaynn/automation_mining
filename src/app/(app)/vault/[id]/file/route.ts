import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { fileCsp, getFile } from "@/server/storage";

/**
 * Streams a vault file after checking access. The SELECT runs under the
 * user's RLS context, so a restricted or other-company document is simply
 * not found. Every view and download is written to the audit trail.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const { ctx } = await requireUser("vault.view");
  const sp = new URL(req.url).searchParams;
  const inline = sp.get("inline") === "1";
  const version = Number(sp.get("v") ?? 0) || null;

  const row = await withCtx(ctx, async (tx) => {
    const [r] = await tx`
      select d.title, d.company_id, v.storage_key, v.filename, v.mime, v.version, v.sha256
      from documents d
      join document_versions v on v.document_id = d.id and v.version = coalesce(${version}::int, d.current_version)
      where d.id = ${id} and d.deleted_at is null`;
    if (r) await audit(tx, ctx, inline ? "document.viewed" : "document.downloaded", "document", id, { version: r.version }, r.companyId);
    return r;
  });
  if (!row) return new Response("Not found", { status: 404 });

  const data = await getFile(row.storageKey);
  const safeName = row.filename.replace(/["\\\r\n]/g, "_");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": row.mime,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(row.filename)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // A previewed file is shown, never run. PDFs keep Chrome's viewer working
      // (it refuses sandboxed frames); everything else is fully sandboxed.
      "Content-Security-Policy": fileCsp(row.mime),
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
}

