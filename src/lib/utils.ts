import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Business clock. Deadlines are counted in Pakistan days, wherever you sit. */
export const APP_TZ = "Asia/Karachi";

const ymdFmt = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export function ymd(d: Date | string) {
  return ymdFmt.format(new Date(d));
}

/** Whole calendar days from today to `d` in Pakistan time (negative = past). */
export function daysFromToday(d: Date | string, now: Date = new Date()) {
  const a = Date.parse(`${ymd(now)}T00:00:00Z`);
  const b = Date.parse(`${ymd(d)}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export type Urgency = "overdue" | "today" | "soon" | "upcoming" | "later" | "done";

export function urgencyOf(due: Date | string, done = false): Urgency {
  if (done) return "done";
  const n = daysFromToday(due);
  if (n < 0) return "overdue";
  if (n === 0) return "today";
  if (n <= 3) return "soon";
  if (n <= 14) return "upcoming";
  return "later";
}

/** "Overdue by 2 days", "Due today", "Due tomorrow", "Due in 5 days", "Due 12 Nov". */
export function dueLabel(due: Date | string) {
  const n = daysFromToday(due);
  if (n < -1) return `Overdue by ${-n} days`;
  if (n === -1) return "Overdue by 1 day";
  if (n === 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  if (n <= 14) return `Due in ${n} days`;
  return `Due ${formatDate(due)}`;
}

export function formatDate(d: Date | string | null | undefined, withYear?: boolean) {
  if (!d) return "—";
  const date = new Date(d);
  const sameYear = ymd(date).slice(0, 4) === ymd(new Date()).slice(0, 4);
  return date.toLocaleDateString("en-GB", {
    timeZone: APP_TZ,
    day: "numeric",
    month: "short",
    ...(withYear || !sameYear ? { year: "numeric" } : {}),
  });
}

export function formatDateTime(d: Date | string | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-GB", {
    timeZone: APP_TZ,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function timeAgo(d: Date | string | null | undefined) {
  if (!d) return "never";
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days} d ago`;
  return formatDate(d);
}

export function money(amount: number | string | null | undefined, currency = "PKR") {
  if (amount === null || amount === undefined || amount === "") return "—";
  const n = Number(amount);
  return new Intl.NumberFormat(currency === "PKR" ? "en-PK" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(n);
}

export function compactMoney(amount: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(amount);
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}
