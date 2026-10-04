import { asSystem } from "@/server/db";
import { getFile } from "@/server/storage";

/**
 * Serves vault files marked "public" (website photos uploaded through the
 * CMS). Anything else returns 404, the same as a missing file, so this
 * endpoint cannot be used to probe for confidential documents.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });

  const row = await asSystem(async (tx) => {
    const [r] = await tx`
      select v.storage_key, v.mime, v.sha256 from documents d
      join document_versions v on v.document_id = d.id and v.version = d.current_version
      where d.id = ${id} and d.confidentiality = 'public' and d.deleted_at is null`;
    return r;
  });
  if (!row || !row.mime.startsWith("image/")) return new Response("Not found", { status: 404 });

  const data = await getFile(row.storageKey);
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": row.mime,
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      ETag: `"${row.sha256}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
