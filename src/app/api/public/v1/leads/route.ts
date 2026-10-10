import { NextResponse } from "next/server";
import { z } from "zod";
import { ipFrom } from "@/server/auth/session";
import { asSystem, SYSTEM } from "@/server/db";
import { checkApiKey, rateLimit } from "@/server/services/api-keys";
import { upsertLead } from "@/server/services/leads";

/**
 * Website lead intake. Called server-to-server by gbmines.com (never from a
 * browser), authenticated with a per-site API key. The website forwards the
 * visitor's IP so abuse can be limited per visitor, not per website.
 */
const text = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : undefined));

const Body = z.object({
  form: z.enum(["investor_desk", "contact", "document_request"]),
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().email().max(200),
  entity: text(200),
  country: text(100),
  phone: text(40),
  interested_company: text(200),
  interested_mines: text(400),
  field_visit: text(40),
  subject: text(200),
  message: text(5000),
  requested_document: text(200),
  page: text(300),
  utm: z.record(z.string(), z.string().max(200)).optional(),
  botcheck: z.any().optional(),
});

const SOURCE = { investor_desk: "website_investor", contact: "website_contact", document_request: "website_document" } as const;

export async function POST(req: Request) {
  const site = await checkApiKey(req, "leads:write");
  if (!site) return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });

  // Sent by the website server. If gbmines.com is behind Cloudflare it should
  // forward CF-Connecting-IP here. Without it, fall back to the caller.
  const visitor = req.headers.get("x-visitor-ip") ?? ipFrom(req.headers) ?? "unknown";
  if (!rateLimit(`lead:${visitor}`, 8, 60 * 60 * 1000)) {
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
  }

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch {
    return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
  }

  // Honeypot: real visitors never fill this hidden field. Pretend success.
  if (body.botcheck) return NextResponse.json({ ok: true });

  const message = [
    body.subject && `Subject: ${body.subject}`,
    body.requested_document && `Requested document: ${body.requested_document}`,
    body.message,
  ]
    .filter(Boolean)
    .join("\n\n");

  const result = await asSystem((tx) =>
    upsertLead(tx, { ...SYSTEM, label: `Website (${site.name})`, ip: visitor }, {
      source: SOURCE[body.form],
      kind: body.form === "investor_desk" ? "investor" : body.form === "document_request" ? "investor" : "general",
      name: body.name,
      entity: body.entity,
      email: body.email,
      phone: body.phone,
      country: body.country,
      interestedCompany: body.interested_company,
      interestedSites: body.interested_mines,
      fieldVisit: body.field_visit,
      message: message || null,
      sourceDetail: { page: body.page, utm: body.utm, form: body.form, site: site.name },
    })
  );

  return NextResponse.json({ ok: true, ref: result.ref });
}
