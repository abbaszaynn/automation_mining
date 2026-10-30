import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { fileCsp, getFile } from "@/server/storage";

/** A bank statement file. Finance and the executives only (row-level security); every view is audited. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) return new Response("Not found", { status: 404 });
  const { ctx } = await requireUser("finance.view");
  const row = await withCtx(ctx, async (tx) => {
    const [r] = await tx`select file_key, file_name, file_mime from bank_statements where id = ${id} and file_key is not null`;
    if (r) await audit(tx, ctx, "finance.statement_viewed", "bank_statement", id);
    return r;
  });
  if (!row) return new Response("Not found", { status: 404 });

  const data = await getFile(row.fileKey);
  const safeName = row.fileName.replace(/["\\\r\n]/g, "_");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": row.fileMime,
      "Content-Disposition": `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": fileCsp(row.fileMime),
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
}
