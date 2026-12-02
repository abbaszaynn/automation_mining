import { UserError } from "../action";
import { audit } from "../audit";
import type { Ctx, Tx } from "../db";
import { ALLOWED_MIME, MAX_UPLOAD_BYTES, putFile, sniffMime } from "../storage";

export type Confidentiality = "public" | "internal" | "confidential" | "restricted";

export const CATEGORIES = [
  "correspondence",
  "licence",
  "lease_deed",
  "geological_report",
  "survey_map",
  "corporate",
  "financial",
  "legal",
  "proof_of_completion",
  "investor",
  "photo",
  "general",
] as const;

export const CATEGORY_LABEL: Record<string, string> = {
  correspondence: "Correspondence",
  licence: "Licence / permit",
  lease_deed: "Lease deed",
  geological_report: "Geological report",
  survey_map: "Survey / map",
  corporate: "Corporate (SECP)",
  financial: "Financial",
  legal: "Legal",
  proof_of_completion: "Proof of completion",
  investor: "Investor material",
  photo: "Photograph",
  general: "General",
};

/** Validates and encrypts an uploaded file. Returns what a version row needs. */
export async function readUpload(file: File | null) {
  if (!file || file.size === 0) throw new UserError("Choose a file to upload.");
  if (file.size > MAX_UPLOAD_BYTES) throw new UserError(`Files must be ${MAX_UPLOAD_BYTES / 1024 / 1024} MB or smaller.`);
  const data = Buffer.from(await file.arrayBuffer());
  const mime = sniffMime(data, file.type);
  if (!mime || !ALLOWED_MIME[mime]) {
    throw new UserError("That file type isn't accepted. Upload a PDF, image (JPG, PNG, WebP), Word, Excel or text file.");
  }
  const stored = await putFile(data);
  const filename = file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 160) || `upload.${ALLOWED_MIME[mime]}`;
  return { data, mime, filename, ...stored };
}

type Upload = Awaited<ReturnType<typeof readUpload>>;

export async function createDocument(
  tx: Tx,
  ctx: Ctx,
  upload: Upload,
  meta: {
    title: string;
    category: string;
    confidentiality: Confidentiality;
    companyId: string | null;
    leaseId?: string | null;
    correspondenceId?: string | null;
    tags?: string[];
    ocrText?: string | null;
    note?: string | null;
  }
) {
  const [doc] = await tx`
    insert into documents ${tx({
      title: meta.title,
      category: meta.category,
      confidentiality: meta.confidentiality,
      companyId: meta.companyId,
      leaseId: meta.leaseId ?? null,
      correspondenceId: meta.correspondenceId ?? null,
      tags: meta.tags ?? [],
      ocrText: meta.ocrText ?? null,
      currentVersion: 1,
      createdBy: ctx.userId,
    })}
    returning id`;
  await tx`
    insert into document_versions ${tx({
      documentId: doc.id,
      version: 1,
      storageKey: upload.key,
      filename: upload.filename,
      mime: upload.mime,
      sizeBytes: upload.size,
      sha256: upload.sha256,
      note: meta.note ?? null,
      uploadedBy: ctx.userId,
    })}`;
  await audit(tx, ctx, "document.created", "document", doc.id, { title: meta.title, sha256: upload.sha256, confidentiality: meta.confidentiality }, meta.companyId);
  return doc.id as string;
}

export async function addVersion(tx: Tx, ctx: Ctx, documentId: string, upload: Upload, note: string | null) {
  const [doc] = await tx`update documents set current_version = current_version + 1 where id = ${documentId} returning current_version, company_id`;
  if (!doc) throw new UserError("Document not found.");
  await tx`
    insert into document_versions ${tx({
      documentId,
      version: doc.currentVersion,
      storageKey: upload.key,
      filename: upload.filename,
      mime: upload.mime,
      sizeBytes: upload.size,
      sha256: upload.sha256,
      note,
      uploadedBy: ctx.userId,
    })}`;
  await audit(tx, ctx, "document.version_added", "document", documentId, { version: doc.currentVersion, sha256: upload.sha256 }, doc.companyId);
  return doc.currentVersion as number;
}
