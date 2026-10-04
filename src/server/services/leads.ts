import { UserError } from "../action";
import { audit } from "../audit";
import { decryptString, encryptString, randomToken, sha256 } from "../auth/crypto";
import type { Ctx, Tx } from "../db";
import { env } from "../env";
import { formatDate } from "@/lib/utils";
import { notify, notifyRoles } from "./notify";

export const STAGES = ["new", "qualified", "nda", "data_room", "site_visit", "term_sheet", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  new: "New",
  qualified: "Qualified",
  nda: "NDA",
  data_room: "Data room",
  site_visit: "Site visit",
  term_sheet: "Term sheet",
  won: "Won",
  lost: "Lost",
};

export const STAGE_HINT: Record<Stage, string> = {
  new: "Not contacted yet. First reply due within one business day.",
  qualified: "Real interest and capacity confirmed on a call or email.",
  nda: "Non-disclosure agreement sent or signed.",
  data_room: "Confidential documents shared through the data room.",
  site_visit: "Field visit to a concession planned or done.",
  term_sheet: "Commercial terms under negotiation.",
  won: "Agreement signed.",
  lost: "Closed without a deal.",
};

export const SOURCE_LABEL: Record<string, string> = {
  website_investor: "Website · investor desk",
  website_contact: "Website · contact form",
  website_document: "Website · document request",
  manual: "Entered by staff",
  whatsapp: "WhatsApp",
  referral: "Referral",
  event: "Event / conference",
};

const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|live|icloud|aol|proton|protonmail|yandex|mail)\./i;

export type LeadInput = {
  kind: string;
  name: string;
  entity?: string | null;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  interestedCompany?: string | null;
  interestedSites?: string | null;
  fieldVisit?: string | null;
  message?: string | null;
  estValueUsd?: number | null;
};

/** Transparent 0–100 score. Every point has a reason the team can read. */
export function scoreLead(l: LeadInput) {
  const reasons: [string, number][] = [];
  if (l.kind === "investor") reasons.push(["Investor enquiry", 20]);
  else if (l.kind === "buyer") reasons.push(["Buyer / offtaker", 15]);
  else if (l.kind === "partner") reasons.push(["Partnership enquiry", 10]);
  if (l.entity && l.entity.trim().length > 1) reasons.push(["Named a company or fund", 10]);
  if (l.email && !FREE_MAIL.test(l.email)) reasons.push(["Company email domain", 10]);
  if (l.phone) reasons.push(["Left a phone number", 5]);
  if (l.fieldVisit && /^y/i.test(l.fieldVisit)) reasons.push(["Wants a field visit", 15]);
  if (l.interestedSites && !/not sure|all/i.test(l.interestedSites)) reasons.push(["Named a specific site", 10]);
  if (l.message && l.message.trim().length > 120) reasons.push(["Detailed message", 10]);
  if (l.country && !/^(pk|pakistan)$/i.test(l.country.trim())) reasons.push(["International", 5]);
  if (l.estValueUsd && l.estValueUsd >= 1_000_000) reasons.push(["Ticket size $1M+", 15]);
  const score = Math.min(100, reasons.reduce((a, [, p]) => a + p, 0));
  return { score, reasons };
}

async function defaultOwner(tx: Tx): Promise<string | null> {
  const [s] = await tx`select value from settings where key = 'leads.default_owner'`;
  if (s?.value) return s.value as string;
  const [ir] = await tx`select id from users where role = 'investor_relations' and status = 'active' order by created_at limit 1`;
  return ir?.id ?? null;
}

/**
 * Create a lead, or fold a repeat submission into the existing one, so the
 * same investor writing twice never becomes two people chasing them.
 */
export async function upsertLead(
  tx: Tx,
  ctx: Ctx,
  input: LeadInput & { source: string; sourceDetail?: Record<string, unknown>; ownerId?: string | null; companyId?: string | null }
): Promise<{ id: string; ref: string; duplicate: boolean }> {
  const email = input.email?.trim().toLowerCase() || null;

  if (email) {
    const [existing] = await tx`
      select id, ref, owner_id, name from leads
      where lower(email) = ${email} and duplicate_of is null and stage <> 'lost'
      order by created_at desc limit 1`;
    if (existing) {
      await tx`
        insert into lead_activities (lead_id, company_id, actor_id, type, body)
        values (${existing.id}, ${input.companyId ?? null}, ${ctx.userId}, 'system',
                ${`Contacted us again via ${SOURCE_LABEL[input.source] ?? input.source}.` + (input.message ? `\n\n"${input.message.slice(0, 2000)}"` : "")})`;
      await tx`update leads set next_followup_at = least(coalesce(next_followup_at, now() + interval '1 day'), now() + interval '1 day') where id = ${existing.id}`;
      if (existing.ownerId) {
        await notify(tx, existing.ownerId, {
          kind: "lead.repeat",
          title: `${existing.name} got in touch again`,
          body: `${existing.ref} submitted another enquiry. Reply within one business day.`,
          link: `/leads/${existing.id}`,
        });
      }
      await audit(tx, ctx, "lead.repeat_contact", "lead", existing.id, { source: input.source });
      return { id: existing.id, ref: existing.ref, duplicate: true };
    }
  }

  const { score } = scoreLead(input);
  const ownerId = input.ownerId ?? (await defaultOwner(tx));
  const [lead] = await tx`
    insert into leads ${tx({
      companyId: input.companyId ?? null,
      kind: input.kind,
      name: input.name,
      entity: input.entity ?? null,
      email,
      phone: input.phone ?? null,
      country: input.country ?? null,
      interestedCompany: input.interestedCompany ?? null,
      interestedSites: input.interestedSites ?? null,
      fieldVisit: input.fieldVisit ?? null,
      message: input.message ?? null,
      estValueUsd: input.estValueUsd ?? null,
      source: input.source,
      sourceDetail: tx.json((input.sourceDetail ?? {}) as never),
      score,
      ownerId,
      nextFollowupAt: new Date(Date.now() + 24 * 3600 * 1000),
    })}
    returning id, ref`;

  await tx`insert into lead_activities (lead_id, company_id, actor_id, type, body) values (${lead.id}, ${input.companyId ?? null}, ${ctx.userId}, 'system', ${`Lead created from ${SOURCE_LABEL[input.source] ?? input.source}. Score ${score}/100.`})`;
  await audit(tx, ctx, "lead.created", "lead", lead.id, { source: input.source, score });

  const headline = `${input.name}${input.entity ? ` (${input.entity})` : ""}${input.country ? `, ${input.country}` : ""}`;
  const notice = {
    kind: "lead.new",
    title: `New ${input.kind} lead: ${headline}`,
    body: `${lead.ref} · score ${score}/100 · ${SOURCE_LABEL[input.source] ?? input.source}.${input.interestedSites ? ` Interested in ${input.interestedSites}.` : ""}`,
    link: `/leads/${lead.id}`,
    dedupe: lead.id,
  };
  if (ownerId) await notify(tx, ownerId, { ...notice, channels: ["in_app", "email", "whatsapp"] });
  // Investors with real intent go straight to the CEO as well.
  if (input.kind === "investor" && score >= 50) await notifyRoles(tx, ["ceo"], { ...notice, channels: ["in_app", "whatsapp"] });

  return { id: lead.id, ref: lead.ref, duplicate: false };
}

export async function moveStage(tx: Tx, ctx: Ctx, leadId: string, stage: Stage, note?: string | null) {
  const [before] = await tx`select stage, company_id, name from leads where id = ${leadId}`;
  if (!before) throw new UserError("Lead not found.");
  if (before.stage === stage) return;
  if (stage === "lost" && !note) throw new UserError("Say briefly why this lead was lost. It improves future qualification.");
  await tx`
    update leads set stage = ${stage}, lost_reason = ${stage === "lost" ? (note ?? null) : null},
      last_contacted_at = case when ${stage} <> 'lost' then now() else last_contacted_at end
    where id = ${leadId}`;
  await tx`
    insert into lead_activities (lead_id, company_id, actor_id, type, body)
    values (${leadId}, ${before.companyId}, ${ctx.userId}, 'stage', ${`${STAGE_LABEL[before.stage as Stage]} → ${STAGE_LABEL[stage]}${note ? `: ${note}` : ""}`})`;
  await audit(tx, ctx, "lead.stage", "lead", leadId, { from: before.stage, to: stage }, before.companyId);
  if (stage === "won" || stage === "term_sheet") {
    await notifyRoles(tx, ["ceo"], {
      kind: "lead.milestone",
      title: stage === "won" ? `Deal won: ${before.name}` : `Term sheet stage: ${before.name}`,
      body: `Investor relations moved this lead to ${STAGE_LABEL[stage]}.`,
      link: `/leads/${leadId}`,
      dedupe: `${leadId}:${stage}`,
      channels: ["in_app", "whatsapp"],
    });
  }
}

// ── Data room ────────────────────────────────────────────────────────────────

export function dataRoomUrl(token: string) {
  return `${env.appUrl}/dr/${token}`;
}

export async function grantDataRoom(
  tx: Tx,
  ctx: Ctx,
  p: { leadId: string; documentId: string; days: number; maxViews: number; message?: string | null }
) {
  const [lead] = await tx`select id, name, company_id from leads where id = ${p.leadId}`;
  const [doc] = await tx`select id, title, confidentiality from documents where id = ${p.documentId} and deleted_at is null`;
  if (!lead || !doc) throw new UserError("Lead or document not found.");

  const token = randomToken(24);
  const expiresAt = new Date(Date.now() + p.days * 86400_000);
  const [grant] = await tx`
    insert into data_room_grants ${tx({
      leadId: p.leadId,
      companyId: lead.companyId,
      documentId: p.documentId,
      tokenHash: sha256(token),
      tokenEnc: encryptString(token, "dataroom"),
      expiresAt,
      maxViews: p.maxViews,
      message: p.message ?? null,
      createdBy: ctx.userId,
    })}
    returning id`;
  await tx`
    insert into lead_activities (lead_id, company_id, actor_id, type, body)
    values (${p.leadId}, ${lead.companyId}, ${ctx.userId}, 'data_room',
            ${`Shared "${doc.title}" until ${formatDate(expiresAt, true)} (max ${p.maxViews} views).`})`;
  await tx`update leads set stage = 'data_room' where id = ${p.leadId} and stage in ('new','qualified','nda')`;
  await audit(tx, ctx, "dataroom.granted", "document", p.documentId, { leadId: p.leadId, grantId: grant.id, expiresAt, maxViews: p.maxViews });
  return { grantId: grant.id as string, url: dataRoomUrl(token) };
}

export function grantLink(tokenEnc: string | null) {
  return tokenEnc ? dataRoomUrl(decryptString(tokenEnc, "dataroom")) : null;
}
