import "./env";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { asSystem, SYSTEM, sql, type Tx } from "../src/server/db";
import { hashPassword } from "../src/server/auth/password";
import { putFile } from "../src/server/storage";
import { newApiKey } from "../src/server/services/api-keys";
import { createTask } from "../src/server/services/tasks";
import { upsertLead, moveStage } from "../src/server/services/leads";
import { slugify } from "../src/lib/utils";

/**
 * First-run data. Two kinds, kept apart on purpose:
 *  - REAL: companies, concessions, polygons and website content, imported
 *    from the gbmines.com codebase (db/seed/website.json).
 *  - DEMO: people, letters, deadlines, leads and lease dates, so every screen
 *    has something to show. Flagged with settings.demo_data = true and a
 *    banner in the app until an administrator clears it.
 */

const ctx = { ...SYSTEM, label: "Seed" };
const DAY = 86_400_000;
const days = (n: number, hour = 11) => {
  const d = new Date(Date.now() + n * DAY);
  d.setUTCHours(hour - 5, 0, 0, 0); // hour in Pakistan time
  return d;
};

type Site = {
  companies: {
    id: string;
    name: string;
    locations: { name: string; polygon: { lat: number; lng: number }[] }[];
    deposits: { name: string; location?: string; type?: string; details?: string[]; licenceHolder?: string; status?: string; roadAccess?: boolean }[];
    documents: { id: string; title: string; type: string; url: string; access?: string }[];
  }[];
  news: { id: string; title: string; excerpt: string; content: string; imageUrl: string; publishDate: string; companyId?: string }[];
  faq: { question: string; answer: string }[];
  directors: { name: string; role: string; bio: string; motto: string; photo: string; statement?: string }[];
  gallery: { id: string; url: string; title: string; description: string; companyName: string; mineral?: string; properties?: string; site?: string }[];
};

async function demoPdf(title: string, lines: string[]) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  page.drawText("DEMO DOCUMENT · replace with the real scan", { x: 50, y: 800, size: 9, font, color: rgb(0.7, 0.3, 0.1) });
  page.drawText(title, { x: 50, y: 760, size: 16, font: bold });
  lines.forEach((l, i) => page.drawText(l, { x: 50, y: 720 - i * 18, size: 11, font, maxWidth: 495 }));
  return Buffer.from(await pdf.save());
}

async function addDoc(tx: Tx, p: { title: string; category: string; confidentiality: string; companyId: string | null; leaseId?: string | null; lines: string[]; tags?: string[] }) {
  const data = await demoPdf(p.title, p.lines);
  const stored = await putFile(data);
  const [doc] = await tx`
    insert into documents ${tx({ title: p.title, category: p.category, confidentiality: p.confidentiality, companyId: p.companyId, leaseId: p.leaseId ?? null, tags: p.tags ?? [], ocrText: p.lines.join("\n"), currentVersion: 1 })}
    returning id`;
  await tx`insert into document_versions ${tx({ documentId: doc.id, version: 1, storageKey: stored.key, filename: `${slugify(p.title)}.pdf`, mime: "application/pdf", sizeBytes: stored.size, sha256: stored.sha256 })}`;
  return doc.id as string;
}

export type SeedOptions = { demo: boolean; admin?: { email: string; name: string } };

export async function seed(opts: SeedOptions = { demo: true }) {
  const demo = opts.demo;
  const site: Site = JSON.parse(readFileSync("db/seed/website.json", "utf8"));
  const password = process.env.SEED_PASSWORD ?? `Dz-${randomBytes(9).toString("base64url")}!7`;
  const pwHash = await hashPassword(password);

  const result = await asSystem(async (tx) => {
    // ── Companies (real) ─────────────────────────────────────────────────────
    const [parent] = await tx`insert into companies ${tx({ slug: "dz-consortium", name: "Durr & Zircon Consortium", legalName: "Durr & Zircon Mines Consortium", kind: "parent", secpCuin: "0297552", address: "Office 5, Qasimi Market, in front of CMH Gilgit, Gilgit-Baltistan" })} returning id`;
    const [durr] = await tx`insert into companies ${tx({ slug: "durr-mines", name: "Durr Mines & Minerals", legalName: "Durr Mines and Minerals (Pvt) Ltd", kind: "subsidiary", parentId: parent.id })} returning id`;
    const [zircon] = await tx`insert into companies ${tx({ slug: "zircon-mines", name: "Zircon Mines", legalName: "Zircon Mines (Pvt) Ltd", kind: "subsidiary", parentId: parent.id })} returning id`;
    const [earth] = await tx`insert into companies ${tx({ slug: "earth-lux", name: "Earth Lux Mines & Minerals", legalName: "Earth Lux Mines & Minerals (Pvt) Ltd", kind: "subsidiary", parentId: parent.id, secpCuin: "0238137" })} returning id`;
    const holderCompany = (holder?: string) =>
      /zircon/i.test(holder ?? "") ? zircon.id : /earth/i.test(holder ?? "") ? earth.id : durr.id;

    // ── Departments ──────────────────────────────────────────────────────────
    const dept: Record<string, string> = {};
    for (const name of ["Administration", "Compliance & Licensing", "Investor Relations", "Finance", "Geology & Field Operations", "Communications"]) {
      const [d] = await tx`insert into departments (company_id, name) values (${parent.id}, ${name}) returning id`;
      dept[name] = d.id;
    }

    // ── People (demo accounts) ───────────────────────────────────────────────
    // The real team, as listed on gbmines.com (leadership page). Names and
    // titles are theirs; the sign-in addresses and platform roles are a
    // suggested starting point: change them under People & access.
    const demoPeople = [
      { key: "ceo", email: "tabish@gbmines.com", name: "Tabish Hassan", title: "Chief Executive Officer", role: "ceo", dept: "Administration", all: true, digest: 8, wa: true },
      { key: "admin", email: "zain@gbmines.com", name: "Zain Abbas", title: "CEO & Director", role: "admin", dept: "Administration", all: true },
      { key: "ir", email: "daniyal@gbmines.com", name: "Daniyal Ali", title: "Director", role: "investor_relations", dept: "Investor Relations", all: true },
      { key: "head", email: "sabi@gbmines.com", name: "Sabi Uddin", title: "Director", role: "manager", dept: "Compliance & Licensing", all: true },
      { key: "compliance", email: "zubair@gbmines.com", name: "Zubair Abbas", title: "Legal Advisor", role: "compliance", dept: "Compliance & Licensing", all: true },
      { key: "field", email: "kumail@gbmines.com", name: "Kumail Abbas", title: "Project Director", role: "manager", dept: "Geology & Field Operations", all: true },
    ] as const;
    // Production: one administrator, who must replace the one-time password.
    const people: readonly { key: string; email: string; name: string; title: string; role: string; dept: string; all: boolean; digest?: number; wa?: boolean }[] = demo
      ? demoPeople
      : [{ key: "admin", email: opts.admin!.email, name: opts.admin!.name, title: "System administrator", role: "admin", dept: "Administration", all: true }];
    const uid: Record<string, string> = {};
    for (const p of people) {
      const [u] = await tx`
        insert into users ${tx({
          email: p.email, name: p.name, title: p.title, role: p.role, departmentId: dept[p.dept],
          allCompanies: p.all, passwordHash: pwHash,
          digestHour: p.digest ?? null, whatsappAlerts: p.wa ?? false, mustChangePassword: !demo,
        })} returning id`;
      uid[p.key] = u.id;
    }
    if (demo) {
      await tx`update departments set head_id = ${uid.head} where id = ${dept["Compliance & Licensing"]}`;
      await tx`update departments set head_id = ${uid.ceo} where id = ${dept["Administration"]}`;
      await tx`update departments set head_id = ${uid.ir} where id = ${dept["Investor Relations"]}`;
      await tx`update departments set head_id = ${uid.field} where id = ${dept["Geology & Field Operations"]}`;
    }

    // ── Authorities ──────────────────────────────────────────────────────────
    const auth: Record<string, string> = {};
    for (const [name, short] of [
      ["Mines & Minerals Department, Gilgit-Baltistan", "Mines Dept"],
      ["Securities and Exchange Commission of Pakistan", "SECP"],
      ["Federal Board of Revenue", "FBR"],
      ["GB Environmental Protection Agency", "GB-EPA"],
      ["Office of the Deputy Commissioner", "DC Office"],
      ["Revenue Department", "Revenue"],
      ["Forest & Wildlife Department", "Forest"],
    ]) {
      const [a] = await tx`insert into authorities (name, short_name) values (${name}, ${short}) returning id`;
      auth[short] = a.id;
    }

    // ── Leases (real sites & polygons, demo dates) ───────────────────────────
    const leaseIds: Record<string, string> = {};
    let n = 1;
    const allLocations = site.companies.flatMap((c) => c.locations);
    const expiryPlan = [70, 400, 900, 1300, 160, 30, 600, 1500, 820, 1100]; // days from today: some due soon on purpose
    for (const c of site.companies) {
      for (const d of c.deposits) {
        const place = (d.location ?? d.name).split(",")[0].trim();
        const loc = allLocations.find((l) => l.name.toLowerCase().includes(place.toLowerCase().split(" ")[0]));
        const areaKm = Number((d.details ?? []).join(" ").match(/Area:\s*([\d.]+)\s*sq/i)?.[1] ?? NaN);
        const minerals = (d.details ?? []).filter((x) => !/^area|riverbed|licen/i.test(x)).map((x) => x.split(",")[0].replace(/indications?|initial samples recovered|vein exposed at surface/gi, "").trim()).filter(Boolean).slice(0, 5);
        const licenceType = /exploration/i.test((d.details ?? []).join(" ")) ? "exploration_licence" : /reconnaissance/i.test((d.details ?? []).join(" ")) ? "reconnaissance_licence" : "mining_lease";
        const exp = days(expiryPlan[(n - 1) % expiryPlan.length]);
        // The website's own name for the deposit; add the place when the name alone is generic.
        const title = d.name.toLowerCase().includes(place.toLowerCase().split(" ")[0]) ? d.name : `${place} — ${d.name}`;
        const details = d.details ?? [];
        const riverbed = details.join(" ").match(/Riverbed Length:\s*([^,]+)/i)?.[1];
        const stated = /exploration|reconnaissance/i.test(details.join(" "));
        const facts = [
          `Licence holder: ${d.licenceHolder ?? c.name}.`,
          d.status ? `Site status on gbmines.com: ${d.status}.` : null,
          d.type ? `Principal resource: ${d.type}.` : null,
          d.roadAccess ? "Road access to site." : null,
          riverbed ? `Riverbed length: ${riverbed.trim()}.` : null,
          stated ? null : "Licence type to be confirmed from the deed.",
        ].filter(Boolean).join(" ");
        const [l] = await tx`
          insert into leases ${tx({
            companyId: holderCompany(d.licenceHolder ?? c.name),
            leaseNo: `GB-${String(n).padStart(2, "0")}-TBC`,
            name: title,
            minerals,
            district: d.location ?? null,
            areaHectares: Number.isFinite(areaKm) ? areaKm * 100 : null,
            licenceType,
            status: "active",
            grantedOn: demo ? new Date(exp.getTime() - 5 * 365 * DAY) : null,
            expiresOn: demo ? exp : null,
            annualFee: demo ? (licenceType === "mining_lease" ? 250000 : 100000) : null,
            feeDueMonth: demo ? ((n * 3) % 12) + 1 : null,
            royaltyRate: "As per GB Mining Concession Rules",
            conditions: d.status === "Operational" ? "Operational. Quarterly production returns to the Mines Department." : "Exploratory phase. Annual work programme and exploration report required.",
            polygon: loc ? tx.json(loc.polygon as never) : null,
            notes: demo
              ? `${facts} Licence number, grant and expiry dates and fees are DEMO values: enter them from the original deed.`
              : `${facts} Site and boundary imported from gbmines.com. Enter the licence number, dates and fees from the original deed.`,
          })} returning id`;
        leaseIds[place.toLowerCase()] = l.id;
        n++;
      }
    }
    const lease = (k: string) => Object.entries(leaseIds).find(([key]) => key.includes(k))?.[1] ?? null;

    if (demo) {
    // ── Vault documents (demo files) ─────────────────────────────────────────
    // The documents listed on gbmines.com, filed against the right company and
    // site. The files themselves are placeholders until the originals are uploaded.
    const docCategory: Record<string, string> = { Map: "survey_map", "Geological Report": "geological_report", License: "corporate" };
    for (const c of site.companies) {
      for (const w of c.documents) {
        const holder = /zircon/i.test(w.url) ? zircon.id : /durr/i.test(w.url) ? durr.id : c.id === "earth-lux-mines" ? earth.id : durr.id;
        const place = w.title.split(" - ")[1]?.trim();
        const title = w.type === "License" ? `${w.title} — ${holder === zircon.id ? "Zircon Mines (Pvt) Ltd" : "Durr Mines and Minerals (Pvt) Ltd"}` : w.title.replace(" - ", " — ");
        await addDoc(tx, {
          title,
          category: docCategory[w.type] ?? "general",
          confidentiality: w.type === "License" ? "internal" : "confidential",
          companyId: holder,
          leaseId: place ? lease(place.toLowerCase().split(" ")[0]) : null,
          lines: [`Listed on gbmines.com (${w.type}).`, "Placeholder: upload the original file as a new version."],
          tags: [w.type.toLowerCase(), ...(place ? [place.toLowerCase()] : [])],
        });
      }
    }
    const docRestricted = await addDoc(tx, { title: "Consortium shareholding & cap table", category: "corporate", confidentiality: "restricted", companyId: parent.id, lines: ["Shareholding of Durr & Zircon Consortium.", "Restricted: CEO and administrators only."], tags: ["corporate", "shares"] });
    await addDoc(tx, { title: "SECP certificate of incorporation — Earth Lux", category: "corporate", confidentiality: "internal", companyId: earth.id, lines: ["Corporate Unique Identification No. 0238137", "Incorporated 28 August 2023, Gilgit."], tags: ["secp", "incorporation"] });
    await addDoc(tx, { title: "GB Mineral Corridor Report 2026", category: "investor", confidentiality: "public", companyId: parent.id, lines: ["Investor report published on gbmines.com/documents."], tags: ["investor", "report"] });

    // ── Correspondence & tasks (demo) ────────────────────────────────────────
    const letterDoc = async (title: string, lines: string[], companyId: string) =>
      addDoc(tx, { title, category: "correspondence", confidentiality: "internal", companyId, lines });

    const l1doc = await letterDoc("Mines Dept letter — quarterly production return", ["No. DG(M&M)/GB/2026/1187", "Subject: Submission of quarterly production return", "You are directed to submit the production return for the quarter ending September within 15 days."], durr.id);
    const [l1] = await tx`
      insert into correspondence ${tx({ companyId: durr.id, authorityId: auth["Mines Dept"], theirRef: "DG(M&M)/GB/2026/1187", subject: "Submission of quarterly production return (Jul–Sep)", summary: "Mines Department directs Durr Mines to submit the quarterly production return for the Bagicha and Skardu placer operations within 15 days.", receivedVia: "post", receivedAt: days(-17), letterDate: days(-18), leaseId: lease("bagicha"), documentId: l1doc, status: "open", createdBy: uid.compliance })}
      returning id`;
    await createTask(tx, { ...ctx, userId: uid.compliance }, { title: "Submit quarterly production return to Mines Dept", description: "Bagicha marble and Skardu placer gold, July–September. Attach the receiving copy stamped by the Directorate.", kind: "submission", priority: "high", ownerId: uid.compliance, dueAt: days(-2, 17), companyId: durr.id, departmentId: dept["Compliance & Licensing"], correspondenceId: l1.id, leaseId: lease("bagicha"), source: "ai" });

    const l2doc = await letterDoc("Notice of hearing — Licensing Committee", ["No. MMD/LC/2026/442", "Subject: Hearing on renewal of mining lease, Hilal Abad", "The Chief Executive or authorised representative is required to appear before the Licensing Committee."], zircon.id);
    const [l2] = await tx`
      insert into correspondence ${tx({ companyId: zircon.id, authorityId: auth["Mines Dept"], theirRef: "MMD/LC/2026/442", subject: "Hearing before the Licensing Committee — Hilal Abad lease", summary: "The Licensing Committee requires an authorised representative to appear with the original lease deed and the last two annual work reports.", receivedVia: "whatsapp", receivedAt: days(-3), letterDate: days(-4), leaseId: lease("hilal"), documentId: l2doc, status: "open", createdBy: uid.compliance })}
      returning id`;
    await createTask(tx, { ...ctx, userId: uid.compliance }, { title: "Appear before Licensing Committee — Hilal Abad", description: "Carry the original lease deed, last two annual work reports and the authority letter for the representative.", kind: "committee", priority: "critical", ownerId: uid.head, dueAt: days(2, 10), companyId: zircon.id, departmentId: dept["Compliance & Licensing"], correspondenceId: l2.id, leaseId: lease("hilal"), source: "ai" });
    await createTask(tx, { ...ctx, userId: uid.compliance }, { title: "Prepare authority letter for the committee representative", kind: "action", priority: "high", ownerId: uid.compliance, dueAt: days(1, 15), companyId: zircon.id, departmentId: dept["Compliance & Licensing"], correspondenceId: l2.id, source: "manual" });

    const l3doc = await letterDoc("EPA notice — environmental monitoring report", ["No. EPA-GB/2026/319", "Subject: Environmental monitoring report", "Submit the half-yearly environmental monitoring report for Jutial Nala."], earth.id);
    const [l3] = await tx`
      insert into correspondence ${tx({ companyId: earth.id, authorityId: auth["GB-EPA"], theirRef: "EPA-GB/2026/319", subject: "Half-yearly environmental monitoring report — Jutial Nala", summary: "GB-EPA asks for the half-yearly environmental monitoring report for the Jutial Nala site.", receivedVia: "email", receivedAt: days(-12), letterDate: days(-13), leaseId: lease("jutial"), documentId: l3doc, status: "closed", createdBy: uid.compliance })}
      returning id`;
    const done = await createTask(tx, { ...ctx, userId: uid.compliance }, { title: "Submit environmental monitoring report to GB-EPA", kind: "submission", priority: "normal", ownerId: uid.compliance, dueAt: days(-1), companyId: earth.id, departmentId: dept["Compliance & Licensing"], correspondenceId: l3.id, leaseId: lease("jutial"), source: "ai" });
    const proof = await addDoc(tx, { title: "Receiving copy — EPA monitoring report", category: "proof_of_completion", confidentiality: "internal", companyId: earth.id, lines: ["Received by GB-EPA, stamped."] });
    if (done) {
      await tx`update tasks set status = 'done', completed_at = ${days(-3)}, completed_by = ${uid.compliance}, proof_document_id = ${proof}, completion_note = 'Delivered by hand, receiving copy attached.' where id = ${done.id}`;
      await tx`insert into task_events (task_id, company_id, actor_id, type, note, at) values (${done.id}, ${earth.id}, ${uid.compliance}, 'done', 'Delivered by hand, receiving copy attached.', ${days(-3)})`;
    }

    await createTask(tx, ctx, { title: "Renew vehicle fitness certificates (field fleet)", kind: "action", priority: "normal", ownerId: uid.field, dueAt: days(6), companyId: durr.id, departmentId: dept["Geology & Field Operations"], requiresProof: true });
    await createTask(tx, ctx, { title: "Collect Shigar surface samples for assay", description: "Twelve grab samples along the mapped vein; GPS-tag each.", kind: "inspection", priority: "normal", ownerId: uid.field, dueAt: days(11), companyId: zircon.id, departmentId: dept["Geology & Field Operations"], leaseId: lease("shigar") });

    // Letter waiting for the admin to confirm what the reader extracted.
    const l4doc = await letterDoc("FBR notice — withholding statement", ["No. FBR/IR/GLT/2026/88", "Subject: Filing of withholding tax statement", "Please file the quarterly withholding statement within 10 days."], parent.id);
    await tx`
      insert into correspondence ${tx({ companyId: parent.id, authorityId: auth["FBR"], theirRef: "FBR/IR/GLT/2026/88", subject: "Filing of withholding tax statement", receivedVia: "post", receivedAt: days(0), letterDate: days(-1), documentId: l4doc, status: "triage", createdBy: uid.compliance,
        rawText: "No. FBR/IR/GLT/2026/88\nSubject: Filing of withholding tax statement\nPlease file the quarterly withholding statement within 10 days.",
        aiExtraction: tx.json({ subject: "Filing of withholding tax statement", authority: "Federal Board of Revenue", theirRef: "FBR/IR/GLT/2026/88", letterDate: days(-1).toISOString().slice(0, 10), summary: "FBR asks for the quarterly withholding statement within 10 days.", actions: [{ title: "File quarterly withholding tax statement", dueDate: days(9).toISOString().slice(0, 10), kind: "filing" }], engine: "rules", confidence: "medium" } as never) })}`;

    // ── Leads (demo) ─────────────────────────────────────────────────────────
    const leadCtx = { ...ctx, label: "Website (seed)" };
    const L = async (p: Parameters<typeof upsertLead>[2], stage?: string, ageDays = 0) => {
      const r = await upsertLead(tx, leadCtx, { ownerId: uid.ir, ...p });
      await tx`update leads set created_at = ${days(-ageDays)} where id = ${r.id}`;
      await tx`update lead_activities set at = ${days(-ageDays)} where lead_id = ${r.id}`;
      if (stage) await moveStage(tx, { ...ctx, userId: uid.ir, label: "Daniyal Ali (investor_relations)" }, r.id, stage as never, stage === "lost" ? "Wanted producing copper only." : null);
      return r.id;
    };
    const lead1 = await L({ source: "website_investor", kind: "investor", name: "Omar Al-Harthy", entity: "Gulf Horizon Resources Fund", email: "omar.harthy@gulfhorizon.ae", phone: "+971 50 000 0000", country: "United Arab Emirates", interestedCompany: "Durr & Zircon Consortium", interestedSites: "Shigar Copper Deposit", fieldVisit: "Yes, within 3 months", message: "We manage a natural resources mandate and are looking at copper-gold exposure in northern Pakistan. Please share the geological report for Shigar and indicative terms for a JV.", estValueUsd: 4000000 }, "data_room", 9);
    await L({ source: "website_investor", kind: "buyer", name: "Li Wei", entity: "Kashgar Mineral Trading Co.", email: "liwei@ksmtrade.cn", country: "China", interestedSites: "Hilal Abad Polymetallic Complex", message: "Interested in regular supply of nephrite jade blocks. Monthly volume 20 tonnes. Please quote FOB Sost.", fieldVisit: "No" }, "qualified", 5);
    await L({ source: "website_investor", kind: "investor", name: "Daniel Brooks", entity: "Strategic Metals Partners LLC", email: "dbrooks@smpartners.com", phone: "+1 202 000 0000", country: "United States", interestedSites: "Gojal Antimony Deposit", fieldVisit: "Yes", message: "Following the Pakistan–US minerals framework we are building an antimony supply pipeline and would like to discuss the Gojal licence, its exploration data and access.", estValueUsd: 2500000 }, "nda", 4);
    await L({ source: "website_contact", kind: "general", name: "Ahmed Raza", email: "ahmed.raza@gmail.com", country: "Pakistan", message: "Do you hire local drivers for the Skardu site?" }, undefined, 1);
    await L({ source: "website_document", kind: "investor", name: "Faisal Al-Qahtani", entity: "Najd Capital", email: "f.alqahtani@najdcapital.sa", country: "Saudi Arabia", interestedSites: "Shigar, Kharmang", message: "Requested document: Geological Report — Shigar. We follow Reko Diq closely.", estValueUsd: 1500000 }, undefined, 3);
    await L({ source: "referral", kind: "investor", name: "Elena Petrova", entity: "Baltic Ore Holdings", email: "e.petrova@balticore.eu", country: "Estonia", interestedSites: "Placer Gold Skardu", message: "Referred by our Dubai partner." }, "lost", 20);

    // A data room link already shared with the UAE fund.
    await tx`update leads set next_followup_at = ${days(1)}, last_contacted_at = ${days(-2)} where id = ${lead1}`;

    // A restricted document request waiting for the CEO.
    await tx`
      insert into approvals ${tx({ companyId: parent.id, kind: "data_room", title: "Share cap table with Gulf Horizon Resources Fund", detail: "Fund is in data room stage and asks for the consortium shareholding before a site visit. The document is restricted, so it needs your approval.", payload: tx.json({ leadId: lead1, documentId: docRestricted, days: 7, maxViews: 3 } as never), requestedBy: uid.ir })}`;

    }

    // ── Website CMS (real content) ───────────────────────────────────────────
    let order = 0;
    const pub = async (type: string, slug: string, title: string, data: Record<string, unknown>) => {
      await tx`
        insert into cms_entries ${tx({ type, slug, title, data: tx.json(data as never), status: "published", publishedData: tx.json({ ...data, title } as never), publishedAt: new Date(), sortOrder: order++ })}
        on conflict (type, slug) do nothing`;
      // Version 0 = exactly as imported, so the original can always be restored.
      await tx`insert into cms_revisions (entry_id, version, title, data, action) select id, 0, title, data, 'import' from cms_entries where type = ${type} and slug = ${slug}`;
    };
    for (const a of site.news) await pub("news", a.id, a.title, { excerpt: a.excerpt, content: a.content, imageUrl: a.imageUrl, publishDate: a.publishDate.slice(0, 10), companyId: a.companyId });
    order = 0;
    for (const f of site.faq) await pub("faq", slugify(f.question), f.question, { answer: f.answer, category: "General" });
    order = 0;
    for (const d of site.directors) await pub("director", slugify(d.name), d.name, { role: d.role, bio: d.bio, photoUrl: d.photo, motto: d.motto });
    order = 0;
    for (const g of site.gallery) await pub("gallery", g.id, g.title, { url: g.url, description: g.description, companyName: g.companyName, mineral: g.mineral, properties: g.properties, site: g.site });
    order = 0;
    for (const c of site.companies) for (const d of c.documents) await pub("document", d.id, d.title, { docType: d.type, url: d.url, companyId: c.id, access: d.url === "#" || !d.url ? "request" : (d.access ?? "download") });
    order = 0;
    await pub("setting", "contact-email", "Contact email", { value: "info@gbmines.com" });
    await pub("setting", "contact-phone", "Contact phone", { value: "+92 316 9244827" });
    await pub("setting", "contact-address", "Office address", { value: "Office 5, Qasimi Market, in front of CMH Gilgit, Gilgit Baltistan, Pakistan" });

    // ── Settings ─────────────────────────────────────────────────────────────
    const settings: Record<string, unknown> = {
      demo_data: demo,
      "tasks.reminder_days": [7, 3, 1],
      "tasks.escalate_ceo_after_hours": 48,
      "leads.default_owner": uid.ir ?? uid.admin,
      "compliance.default_owner": uid.compliance ?? uid.admin,
      "approvals.ceo_limit_pkr": 500000,
    };
    for (const [key, value] of Object.entries(settings)) {
      await tx`insert into settings (key, value) values (${key}, ${tx.json(value as never)}) on conflict (key) do nothing`;
    }

    // ── Website API key ──────────────────────────────────────────────────────
    const key = newApiKey();
    await tx`insert into api_keys ${tx({ name: "gbmines.com", keyHash: key.hash, keyPrefix: key.prefix, scopes: ["leads:write", "content:read"], createdBy: uid.admin })}`;

    await tx`select audit_append(null, 'Seed', 'system.seeded', 'system', null, null, null, ${tx.json({ demo: true } as never)})`;
    return { apiKey: key.key };
  });

  mkdirSync(".data", { recursive: true });
  const creds = (
    demo
      ? [
          "Durr & Zircon Ops — local demo accounts (development only)",
          `Password for every account: ${password}`,
          "",
          "tabish@gbmines.com   Tabish Hassan, CEO",
          "zain@gbmines.com     Zain Abbas, CEO & Director (system administrator)",
          "daniyal@gbmines.com  Daniyal Ali, Director (investor relations)",
          "sabi@gbmines.com     Sabi Uddin, Director (head of compliance & licensing)",
          "zubair@gbmines.com   Zubair Abbas, Legal Advisor (compliance)",
          "kumail@gbmines.com   Kumail Abbas, Project Director (field operations)",
        ]
      : [
          "Durr & Zircon Ops — first administrator",
          `${opts.admin!.email}  one-time password: ${password}`,
          "Sign in, set up two-factor, choose a new password, then delete this file.",
        ]
  )
    .concat(["", `Website API key (gbmines.com OPS_API_KEY): ${result.apiKey}`, ""])
    .join("\n");
  const file = demo ? ".data/demo-credentials.txt" : ".data/first-admin.txt";
  mkdirSync(".data", { recursive: true });
  writeFileSync(file, creds, { mode: 0o600 });
  console.log(`› Seeded (${demo ? "demo" : "production"}). Sign-in details and the website API key are in ${file}`);
}

export async function seedIfEmpty() {
  const [{ n }] = await sql`select count(*)::int as n from companies`;
  if (n === 0) await seed();
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("scripts/seed.ts")) {
  seedIfEmpty()
    .then(() => sql.end())
    .catch(async (err) => {
      console.error(err);
      await sql.end();
      process.exit(1);
    });
}
