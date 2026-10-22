import { existsSync } from "node:fs";
import path from "node:path";
import { env } from "../env";

/**
 * Letter reading: file → text → suggested action, deadline and authority.
 *
 * Everything here runs on our own server. OCR is Tesseract (English + Urdu),
 * the model is whatever Ollama serves locally. When no model is configured the
 * rule-based reader below still pulls out dates, reference numbers and the
 * issuing authority, so the workflow never depends on AI being available.
 * The admin always confirms before anything is created.
 */

export type Extraction = {
  subject: string | null;
  authority: string | null;
  theirRef: string | null;
  letterDate: string | null; // YYYY-MM-DD
  summary: string | null;
  actions: { title: string; dueDate: string | null; kind: string }[];
  engine: "ollama" | "rules";
  confidence: "high" | "medium" | "low";
};

// ── Text extraction ──────────────────────────────────────────────────────────

/** Pages of a scanned PDF to OCR; letters are short, annexures need not be read. */
const MAX_OCR_PAGES = 4;

/**
 * Tesseract language data. The repository ships eng + urd in ocr/, so reading
 * works offline and needs no download; OCR_LANG_PATH overrides it.
 */
function ocrOptions() {
  const local = path.resolve("ocr");
  const langPath = env.ocrLangPath ?? (existsSync(path.join(local, "eng.traineddata")) ? local : undefined);
  return langPath ? { langPath, gzip: !existsSync(path.join(langPath, "eng.traineddata")), cacheMethod: "none" } : {};
}

async function ocrImages(images: (Buffer | Uint8Array)[]): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker(["eng", "urd"], 1, ocrOptions());
  try {
    const pages: string[] = [];
    for (const img of images) pages.push((await worker.recognize(Buffer.from(img))).data.text);
    return pages.join("\n\n");
  } finally {
    await worker.terminate();
  }
}

/** `ocr: false` takes only text already in the file (fast; for uploads the user waits on). */
export async function extractText(data: Buffer, mime: string, { ocr = env.ocrEnabled } = {}): Promise<string> {
  if (mime === "text/plain") return data.toString("utf8");
  if (mime === "application/pdf") {
    const { extractText: pdfText, getDocumentProxy, renderPageAsImage } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const { text } = await pdfText(pdf, { mergePages: true });
    if (text.trim().length > 40 || !ocr) return text;
    // A scanned PDF has no text layer: render each page (~200 dpi) and OCR it.
    const pages: ArrayBuffer[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_OCR_PAGES); n++) {
      pages.push(await renderPageAsImage(pdf, n, { canvasImport: () => import("@napi-rs/canvas"), scale: 2.8 }));
    }
    return ocrImages(pages.map((p) => new Uint8Array(p)));
  }
  if (mime.startsWith("image/") && ocr) return ocrImages([data]);
  return "";
}

// ── Rule-based reader ────────────────────────────────────────────────────────

const AUTHORITIES: [RegExp, string][] = [
  [/mines?\s*(and|&)\s*minerals?\s*department|directorate\s+(general\s+)?of\s+mines|mineral\s+development/i, "Mines & Minerals Department, Gilgit-Baltistan"],
  [/securities\s+and\s+exchange\s+commission|\bSECP\b/i, "Securities and Exchange Commission of Pakistan"],
  [/federal\s+board\s+of\s+revenue|\bFBR\b/i, "Federal Board of Revenue"],
  [/environmental\s+protection\s+agency|\bEPA\b/i, "GB Environmental Protection Agency"],
  [/deputy\s+commissioner/i, "Office of the Deputy Commissioner"],
  [/revenue\s+department|tehsildar/i, "Revenue Department"],
  [/forest|wildlife/i, "Forest & Wildlife Department"],
];

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || y < 2000 || y > 2100) return null;
  return date.toISOString().slice(0, 10);
}

function findDates(text: string): { iso: string; index: number }[] {
  const out: { iso: string; index: number }[] = [];
  // 15-10-2026, 15/10/2026, 15.10.26 (Pakistani letters are day-first)
  for (const m of text.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/g)) {
    const v = iso(Number(m[3]), Number(m[2]), Number(m[1]));
    if (v) out.push({ iso: v, index: m.index ?? 0 });
  }
  // 15th October 2026, 15 Oct, 2026
  for (const m of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([A-Za-z]{3,9})[,.]?\s+(\d{4})\b/g)) {
    const mi = MONTHS.findIndex((x) => x.startsWith(m[2].toLowerCase().slice(0, 3)));
    if (mi >= 0) {
      const v = iso(Number(m[3]), mi + 1, Number(m[1]));
      if (v) out.push({ iso: v, index: m.index ?? 0 });
    }
  }
  // October 15, 2026
  for (const m of text.matchAll(/\b([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/g)) {
    const mi = MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase().slice(0, 3)));
    if (mi >= 0) {
      const v = iso(Number(m[3]), mi + 1, Number(m[2]));
      if (v) out.push({ iso: v, index: m.index ?? 0 });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

function addDays(isoDate: string, days: number) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The sentences that carry the instruction, not the letterhead or the subject line. */
function summarise(clean: string): string | null {
  // Everything after the "Subject:" line is the body. If the subject shares a
  // line with the body, cut at its first full stop instead.
  const lines = clean.split("\n");
  const at = lines.findIndex((l) => /^\s*Subject\s*[:\-–]/i.test(l));
  let body = at >= 0 ? lines.slice(at + 1).join(" ") : clean.replace(/\s*\n\s*/g, " ");
  if (at >= 0 && !body.trim()) body = lines[at].replace(/^[^.]*\.\s*/, "");
  body = body.replace(/^[\s\S]*?\bSubject\s*[:\-–][^.]*\.\s*/i, "");
  const sentences = body.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 30);
  const key = sentences.filter((x) => /\b(direct|request|require|submit|furnish|appear|hearing|committee|deposit|pay|within)/i.test(x));
  const pick = (key.length ? key : sentences).slice(0, 2).join(" ");
  return pick ? pick.slice(0, 400) : null;
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, "twenty-one": 21, thirty: 30, forty: 40,
  "forty-five": 45, sixty: 60, ninety: 90,
};
const toNumber = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUMBER_WORDS[w.toLowerCase()]);

/** "within 15 days", "within fifteen (15) days", "within a period of one month", "not later than 2 weeks". */
const PERIOD =
  /\b(?:within|in|not\s+later\s+than|no\s+later\s+than|before\s+the\s+expiry\s+of)\s+(?:a\s+period\s+of\s+)?(\d{1,3}|[a-z]+(?:-[a-z]+)?)\s*(?:\(\s*(\d{1,3}|[a-z-]+)\s*\)\s*)?(working\s+|clear\s+)?(days?|weeks?|months?)\b/i;

function addMonths(isoDate: string, months: number) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

/**
 * Sentences, list items ("(i) …", "a) …", "1. …" at the start of a line or
 * after ":" / ";") and ";" parts, each a separate instruction. A number in
 * brackets mid-sentence ("thirty (30) days") is not a list item.
 */
function instructionClauses(body: string): string[] {
  const marker = "\\(?(?:[ivx]{1,4}|[a-h]|\\d{1,2})[).]\\s";
  return body
    .split(new RegExp(`\\n\\s*(?=${marker})|[:;]\\s*(?=${marker})|;\\s*`, "i"))
    .flatMap((s) => s.replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=[A-Z(])/))
    .map((x) => x.replace(new RegExp(`^${marker}\\s*`, "i"), "").trim())
    .filter((x) => x.length > 8);
}

const VERBS = "submit|furnish|provide|produce|deposit|pay|file|obtain|get|sign|execute|complete|apply|renew|clear|arrange";
const PASSIVE: Record<string, string> = {
  deposited: "Deposit", paid: "Pay", submitted: "Submit", furnished: "Furnish", filed: "File", obtained: "Obtain",
  signed: "Sign", executed: "Execute", completed: "Complete", provided: "Provide", produced: "Produce", renewed: "Renew", cleared: "Clear",
};
const kindOf = (verb: string) => (/deposit|pay/i.test(verb) ? "payment" : /\bfil/i.test(verb) ? "filing" : /submit|furnish|provide|produce/i.test(verb) ? "submission" : "action");
/** Cut the deadline clause off an instruction: it has its own field. */
const stripDeadline = (t: string) =>
  t.split(/\s+(?:within|by|before|failing|positively|latest|not later|no later|of the issue|from the date|from the receipt|immediately)\b/i)[0].replace(/[,;:]+$/, "").trim();
const sentenceCase = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * The instructions in one clause. Handles the active voice ("obtain the NOC …")
 * and the passive, including two in one ("the agreement shall be signed and the
 * fee deposited within one month" → Sign the agreement; Deposit the fee).
 */
function instructionsIn(clause: string): { title: string; kind: string }[] {
  const out: { title: string; kind: string }[] = [];
  const passive = [...clause.matchAll(/(?:^|\band\s+|,\s*)((?:the\s+)?[a-z][\w\s()&/-]{2,80}?)\s+(?:shall|must|should|may|is|are|will)?\s*(?:also\s+)?(?:be|been)?\s*(deposited|paid|submitted|furnished|filed|obtained|signed|executed|completed|provided|produced|renewed|cleared)\b/gi)];
  if (passive.length && !new RegExp(`\\b(${VERBS})\\s+(the|a|an|your|all|this|its)\\b`, "i").test(clause)) {
    for (const m of passive) {
      const what = m[1].replace(/\b(shall|must|should|may|is|are|will|also|be|been|and)\b/gi, " ").replace(/\s+/g, " ").trim().replace(/^the\s+/i, "");
      if (what.split(" ").length > 12 || /^(you|it|this|which|that)$/i.test(what)) continue;
      const verb = PASSIVE[m[2].toLowerCase()];
      // Keep acronyms ("EL fee", "NOC"); lower-case only an ordinary first word.
      const object = /^[A-Z][a-z]/.test(what) ? what.charAt(0).toLowerCase() + what.slice(1) : what;
      out.push({ title: `${verb} ${object}`.slice(0, 160), kind: kindOf(verb) });
    }
    return out;
  }
  const m = clause.match(new RegExp(`\\b(${VERBS})\\b[^.;]{0,180}`, "i"));
  if (m) {
    const title = sentenceCase(stripDeadline(m[0]));
    if (title.length >= 8) out.push({ title: title.slice(0, 160), kind: kindOf(m[1]) });
  }
  return out;
}

const shortDate = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "Mines & Minerals Department asks for 2 actions: obtain the NOC by 3 Nov; sign the agreement by 19 Nov." */
function actionSummary(authority: string | null, actions: Extraction["actions"]): string | null {
  const real = actions.filter((a) => !/^(Respond:|Review and respond)/.test(a.title));
  if (!real.length) return null;
  const who = authority ? authority.replace(/,\s*Gilgit-Baltistan$/, "") : "This letter";
  const items = real.map((a) => {
    const what = a.title.replace(/^Attend: /, "attend: ");
    return `${what.charAt(0).toLowerCase()}${what.slice(1)}${a.dueDate ? ` by ${shortDate(a.dueDate)}` : ""}`;
  });
  return `${who} asks for ${real.length === 1 ? "one action" : `${real.length} actions`}: ${items.join("; ")}.`.slice(0, 600);
}

export function readByRules(text: string, receivedOn: string): Extraction {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ");
  const flat = clean.replace(/\s*\n\s*/g, " ");
  const authority = AUTHORITIES.find(([re]) => re.test(clean))?.[1] ?? null;
  const theirRef =
    clean.match(/\b(?:No\.?|Ref(?:erence)?\.?(?:\s*No\.?)?|Letter\s+No\.?)\s*[:#]?\s*([A-Z0-9][A-Z0-9()&\-/.]{3,40})/i)?.[1]?.replace(/[.,]$/, "") ?? null;
  const subject =
    clean.match(/\bSubject\s*[:\-–]\s*(.+)/i)?.[1]?.split(/\n|\.\s/)[0]?.trim().replace(/\.$/, "").slice(0, 200) ?? null;

  const dates = findDates(clean);
  const letterDate = dates[0]?.iso ?? null;
  const base = letterDate ?? receivedOn;

  const actions: Extraction["actions"] = [];
  // A hearing is something to attend; "the Committee has approved" is not.
  const committee = /\b(hearing|appear(?:ance)?\s+before|attend\s+the|personal(?:ly)?\s+present)\b/i.test(clean);
  // The deadline written in one instruction: a date after the letter's, or a
  // period ("within 15 days", "within fifteen (15) days", "one month", "two weeks").
  const dueIn = (clause: string): string | null => {
    const date = findDates(clause).find((d) => d.iso > base)?.iso;
    if (date) return date;
    const p = clause.match(PERIOD);
    if (!p) return null;
    const n = toNumber(p[2] ?? "") ?? toNumber(p[1]);
    if (!n) return null;
    const unit = p[4].toLowerCase();
    if (unit.startsWith("month")) return addMonths(base, n);
    if (unit.startsWith("week")) return addDays(base, n * 7);
    return addDays(base, n + (p[3] ? Math.ceil(n * 0.4) : 0)); // working days ≈ 1.4 calendar days
  };
  // The body is what follows the subject line (or its first full stop, when OCR
  // ran the subject and the body together on one line).
  const lines = clean.split("\n");
  const at = lines.findIndex((l) => /^\s*Subject\s*[:\-–]/i.test(l));
  let body = at >= 0 ? lines.slice(at + 1).join("\n").trim() : clean;
  if (at >= 0 && !body) body = lines[at].replace(/^[^.]*\.\s*/, "");
  const fallbackDue = dueIn(flat);

  if (committee) {
    const c = body.split(/(?<=[.;])\s+/).find((x) => /\b(hearing|appear|attend|present)\b/i.test(x)) ?? flat;
    actions.push({ title: `Attend: ${subject ?? "committee / hearing"}`, dueDate: dueIn(c) ?? fallbackDue, kind: "committee" });
  }
  for (const clause of instructionClauses(body)) {
    if (actions.length >= 6) break;
    for (const a of instructionsIn(clause)) {
      if (actions.some((x) => x.title.toLowerCase() === a.title.toLowerCase())) continue;
      actions.push({ ...a, dueDate: dueIn(clause) ?? fallbackDue });
    }
  }
  if (!actions.length) {
    actions.push({ title: subject ? `Respond: ${subject}` : "Review and respond", dueDate: fallbackDue ?? addDays(base, 14), kind: "action" });
  }
  const due = actions[0]?.dueDate ?? null;

  const found = [authority, theirRef, subject, letterDate, due].filter(Boolean).length;
  return {
    subject,
    authority,
    theirRef,
    letterDate,
    summary: actionSummary(authority, actions) ?? summarise(clean),
    actions,
    engine: "rules",
    confidence: found >= 4 ? "medium" : "low",
  };
}

// ── Local model via Ollama ───────────────────────────────────────────────────

const SCHEMA = {
  type: "object",
  properties: {
    subject: { type: ["string", "null"] },
    authority: { type: ["string", "null"] },
    theirRef: { type: ["string", "null"] },
    letterDate: { type: ["string", "null"], description: "YYYY-MM-DD" },
    summary: { type: ["string", "null"] },
    actions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          dueDate: { type: ["string", "null"] },
          kind: { type: "string", enum: ["action", "committee", "submission", "payment", "filing"] },
        },
        required: ["title", "dueDate", "kind"],
      },
    },
  },
  required: ["subject", "authority", "theirRef", "letterDate", "summary", "actions"],
};

async function readByOllama(text: string, receivedOn: string): Promise<Extraction> {
  const res = await fetch(`${env.ollamaUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(120_000),
    body: JSON.stringify({
      model: env.ollamaModel,
      stream: false,
      format: SCHEMA,
      options: { temperature: 0 },
      messages: [
        {
          role: "system",
          content:
            "You read official letters received by a mining company in Gilgit-Baltistan, Pakistan. " +
            "Letters may be in English or Urdu. Extract who sent it, their reference number, the letter date, " +
            "a one-sentence summary in English, and every action the company must take with its deadline. " +
            "Dates are day-first (15-10-2026 is 15 October). Resolve relative deadlines such as 'within 15 days' " +
            `against the letter date, or against ${receivedOn} if the letter is undated. Use null when unsure; never guess.`,
        },
        { role: "user", content: text.slice(0, 12000) },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama returned ${res.status}`);
  const json = await res.json();
  const parsed = JSON.parse(json.message?.content ?? "{}");
  return { ...parsed, actions: parsed.actions ?? [], engine: "ollama", confidence: "high" };
}

export async function readLetter(text: string, receivedOn: string): Promise<Extraction> {
  const rules = readByRules(text, receivedOn);
  if (env.aiProvider !== "ollama" || text.trim().length < 20) return rules;
  try {
    const ai = await readByOllama(text, receivedOn);
    // Fill any gap the model left with what the rules found.
    return {
      ...ai,
      subject: ai.subject ?? rules.subject,
      authority: ai.authority ?? rules.authority,
      theirRef: ai.theirRef ?? rules.theirRef,
      letterDate: ai.letterDate ?? rules.letterDate,
      actions: ai.actions.length ? ai.actions : rules.actions,
    };
  } catch (err) {
    console.warn("[ai] Ollama unavailable, using rule-based reader:", (err as Error).message);
    return rules;
  }
}
