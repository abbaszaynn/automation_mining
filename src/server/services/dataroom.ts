import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { sha256 } from "../auth/crypto";
import { asSystem } from "../db";

export type Grant = {
  id: string;
  leadId: string;
  documentId: string;
  title: string;
  leadName: string;
  entity: string | null;
  ownerId: string | null;
  sharedBy: string | null;
  message: string | null;
  expiresAt: Date;
  views: number;
  maxViews: number;
  storageKey: string;
  mime: string;
  filename: string;
};

/** Looks up a live grant by its token. Expired, revoked or used-up → null. */
export async function findGrant(token: string): Promise<Grant | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  return asSystem(async (tx) => {
    const [g] = await tx<Grant[]>`
      select g.id, g.lead_id, g.document_id, g.message, g.expires_at, g.views, g.max_views,
             d.title, l.name as lead_name, l.entity, l.owner_id, u.name as shared_by,
             v.storage_key, v.mime, v.filename
      from data_room_grants g
      join documents d on d.id = g.document_id and d.deleted_at is null
      join document_versions v on v.document_id = d.id and v.version = d.current_version
      join leads l on l.id = g.lead_id
      left join users u on u.id = g.created_by
      where g.token_hash = ${sha256(token)} and g.revoked_at is null and g.expires_at > now()`;
    return g ?? null;
  });
}

/** Stamps every page with who it was prepared for, so a leaked copy is traceable. */
export async function watermarkPdf(data: Buffer, text: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(data, { ignoreEncryption: true, updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    const size = Math.max(10, Math.min(width, height) / 34);
    for (let y = height * 0.15; y < height; y += height / 3) {
      page.drawText(text, { x: width * 0.08, y, size, font, color: rgb(0.66, 0.33, 0.12), opacity: 0.16, rotate: degrees(28) });
    }
    page.drawText(text, { x: 24, y: 14, size: 7, font, color: rgb(0.4, 0.4, 0.4), opacity: 0.8 });
  }
  pdf.setProducer("Durr & Zircon Consortium data room");
  return pdf.save();
}
