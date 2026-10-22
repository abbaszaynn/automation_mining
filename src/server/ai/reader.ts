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
  const committee = /\b(committee|hearing|appear(?:ance)?|personal(?:ly)?\s+present|meeting)\b/i.test(clean);
  // The deadline written in one sentence: a date after the letter's, or "within N (working) days".
  const dueIn = (sentence: string): string | null => {
    const date = findDates(sentence).find((d) => d.iso > base)?.iso;
    if (date) return date;
    const w = sentence.match(/within\s+(\d{1,3})\s*(?:\(\w+\)\s*)?(working\s+)?days/i);
    return w ? addDays(base, Number(w[1]) + (w[2] ? Math.ceil(Number(w[1]) * 0.4) : 0)) : null;
  };
  // The body is what follows the subject line (or its first full stop, when OCR
  // ran the subject and the body together on one line).
  const lines = clean.split("\n");
  const at = lines.findIndex((l) => /^\s*Subject\s*[:\-–]/i.test(l));
  let body = at >= 0 ? lines.slice(at + 1).join(" ").replace(/\s+/g, " ").trim() : flat;
  if (at >= 0 && !body) body = lines[at].replace(/^[^.]*\.\s*/, "");
  const sentences = body.split(/(?<=[.!?])\s+(?=[A-Z])/);
  const fallbackDue = dueIn(flat);

  if (committee) {
    const s = sentences.find((x) => /\b(committee|hearing|appear|meeting)\b/i.test(x)) ?? flat;
    actions.push({ title: `Attend: ${subject ?? "committee / hearing"}`, dueDate: dueIn(s) ?? fallbackDue, kind: "committee" });
  }
  for (const sentence of sentences) {
    const m = sentence.match(/\b(submit|furnish|provide|produce|deposit|pay|file)\b[^.]{0,160}/i) ?? sentence.match(/\b(?:be|been)\s+(deposited|paid|submitted|furnished|filed)\b/i);
    if (!m || actions.length >= 3) continue;
    // Read the instruction itself, without the deadline clause (it has its own field).
    let title: string;
    if (/^(be|been)\s/i.test(m[0])) {
      // Passive voice: "The royalty ... shall be deposited in ... before 30-11-2026."
      const what = sentence.slice(0, m.index).replace(/\b(shall|must|should|may|is|are|will|also)\b/gi, " ").replace(/\s+/g, " ").trim().replace(/^the\s+/i, "");
      const verb = { deposited: "Deposit", paid: "Pay", submitted: "Submit", furnished: "Furnish", filed: "File" }[m[1].toLowerCase()] ?? "Submit";
      title = `${verb} ${what.charAt(0).toLowerCase()}${what.slice(1)}`;
    } else {
      title = m[0].split(/\s+(?:within|by|before|failing|positively|latest|of the issue)\b/i)[0].replace(/[,;:]+$/, "").trim();
      title = title.charAt(0).toUpperCase() + title.slice(1);
    }
    if (title.length < 8 || actions.some((a) => a.title === title)) continue;
    actions.push({ title: title.slice(0, 160), dueDate: dueIn(sentence) ?? fallbackDue, kind: /deposit|pay/i.test(m[0]) ? "payment" : /\bfil/i.test(m[0]) ? "filing" : "submission" });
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
    summary: summarise(clean),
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
