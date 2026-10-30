import { AlertTriangle, ExternalLink, FlaskConical, Unplug } from "lucide-react";
import type { ReactNode } from "react";
import { pkr } from "@/lib/projects";
import { cn } from "@/lib/utils";

/*
 * Pieces shared by the Finance page, the project page and the investor
 * portal. Server components: no client JavaScript.
 */

export type Tile = { label: string; value: string; sub?: string; tone?: "ok" | "warn" | "danger" };

export function MoneyTiles({ tiles, className }: { tiles: Tile[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-3 lg:grid-cols-4", className)}>
      {tiles.map((t) => (
        <div key={t.label} className="rounded-xl border border-line bg-surface px-4 py-3">
          <dt className="text-xs text-ink-3">{t.label}</dt>
          <dd className={cn("tabular mt-0.5 text-xl font-semibold", t.tone === "warn" ? "text-warn" : t.tone === "danger" ? "text-danger" : t.tone === "ok" ? "text-ok" : "text-ink")}>
            {t.value}
          </dd>
          {t.sub && <dd className="mt-0.5 truncate text-2xs text-ink-3">{t.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

/**
 * Where a project's money is: spent, with directors (sent, receipts still to
 * come), and still in the bank, against what investors committed.
 */
export function MoneyBar({ invested, transferred, spent, committed }: { invested: number; transferred: number; spent: number; committed?: number }) {
  const whole = Math.max(1, committed ?? 0, invested, transferred);
  const pct = (n: number) => `${Math.max(0, (n / whole) * 100)}%`;
  const withDirectors = Math.max(0, transferred - spent);
  const inBank = Math.max(0, invested - transferred);
  const notYetIn = Math.max(0, (committed ?? 0) - invested);
  const parts: [string, number, string][] = [
    ["Spent", spent, "bg-ink/80"],
    ["With directors", withDirectors, "bg-info"],
    ["In the bank", inBank, "bg-ok"],
    ["Committed, not yet paid in", notYetIn, "bg-surface-2 border border-dashed border-line-strong"],
  ];
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-sunk" role="img" aria-label={parts.map(([l, n]) => `${l} ${pkr(n)}`).join(", ")}>
        {parts.map(([label, n, cls]) => n > 0 && <span key={label} className={cn("h-full", cls)} style={{ width: pct(n) }} />)}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-2xs text-ink-3">
        {parts.map(
          ([label, n, cls]) =>
            (n > 0 || label === "Spent") && (
              <li key={label} className="flex items-center gap-1.5">
                <span className={cn("inline-block size-2 rounded-full", cls)} />
                {label} <span className="tabular text-ink-2">{pkr(n)}</span>
              </li>
            )
        )}
      </ul>
    </div>
  );
}

/** Horizontal bars, largest first. */
export function CategoryBars({ rows }: { rows: { category: string; amount: number; n?: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.amount));
  if (!rows.length) return <p className="text-sm text-ink-3">No spending recorded yet.</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((r) => (
        <li key={r.category} className="text-sm">
          <span className="flex justify-between gap-2">
            <span className="capitalize text-ink-2">{r.category.replaceAll("_", " ")}</span>
            <span className="tabular font-medium text-ink">{pkr(r.amount)}</span>
          </span>
          <span className="mt-1 block h-2 rounded-full bg-surface-2">
            <span className="block h-full rounded-full bg-ink/80" style={{ width: `${Math.max(2, (r.amount / max) * 100)}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Why there are no live figures, or a reminder that these are samples. */
export function ZirconixNotice({
  state,
  appUrl,
  admin,
  className,
}: {
  state: { ok: true; demo: boolean } | { ok: false; reason: "not_connected" | "unreachable"; message: string };
  appUrl: string;
  admin?: boolean;
  className?: string;
}) {
  let icon: ReactNode, title: string, body: ReactNode, tone: string;
  if (state.ok && !state.demo) return null;
  if (state.ok) {
    icon = <FlaskConical className="size-4 text-info" />;
    tone = "border-info/30 bg-info-soft";
    title = "Sample figures";
    body = admin
      ? "Running locally with made-up Zirconix figures. Once ZIRCONIX_DATABASE_URL points at Zirconix, the real numbers appear here."
      : "These are made-up figures for demonstration. Real figures appear once the finance system is connected.";
  } else if (state.reason === "not_connected") {
    icon = <Unplug className="size-4 text-warn" />;
    tone = "border-warn/30 bg-warn-soft";
    title = "Zirconix is not connected";
    body = admin ? (
      <>Set ZIRCONIX_DATABASE_URL to Zirconix&apos;s read-only ops_reader connection (see docs/finance.md) and restart.</>
    ) : (
      "Ask the system administrator to connect Zirconix."
    );
  } else {
    icon = <AlertTriangle className="size-4 text-danger" />;
    tone = "border-danger/30 bg-danger-soft";
    title = "Zirconix could not be reached just now";
    body = admin ? `Figures will return when it answers. (${state.message})` : "Figures will return when it answers. Try again in a minute.";
  }
  return (
    <div className={cn("mb-5 flex gap-3 rounded-lg border px-4 py-3 text-sm", tone, className)}>
      <span className="mt-0.5">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-ink">{title}</p>
        <p className="mt-0.5 text-ink-2">{body}</p>
      </div>
      <a href={appUrl} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 self-start text-xs font-medium text-ink-2 hover:text-ink">
        Zirconix <ExternalLink className="size-3" />
      </a>
    </div>
  );
}
