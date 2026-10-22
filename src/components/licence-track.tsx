import { Check } from "lucide-react";
import Link from "next/link";
import { LICENCE_STAGES, stageIndex } from "@/lib/licensing";
import { cn, daysFromToday, formatDate } from "@/lib/utils";

/*
 * How far each mine is through licensing, drawn the same way everywhere:
 * seven segments, filled up to the step being worked on now.
 */

/** Seven segments: done (green), now (ink), still to come (grey). */
export function StageBar({ stage, className }: { stage: string | null; className?: string }) {
  const at = stageIndex(stage);
  return (
    <span className={cn("flex gap-0.5", className)} role="img" aria-label={at >= 0 ? `Step ${at + 1} of ${LICENCE_STAGES.length}: ${LICENCE_STAGES[at].label}` : "Stage not set"}>
      {LICENCE_STAGES.map((s, i) => (
        <span
          key={s.key}
          title={s.label}
          className={cn("h-2 flex-1 rounded-full", i < at || (s.key === "granted" && i === at) ? "bg-ok" : i === at ? "bg-ink" : "bg-surface-2 ring-1 ring-inset ring-line")}
        />
      ))}
    </span>
  );
}

/** "Due 14 Nov · 23 days", coloured by how close it is. */
export function DueText({ due, className }: { due: string | Date | null; className?: string }) {
  if (!due) return <span className={cn("text-ink-3", className)}>No deadline set</span>;
  const n = daysFromToday(due);
  return (
    <span className={cn(n < 0 ? "font-medium text-danger" : n <= 7 ? "font-medium text-warn" : "text-ink-2", className)}>
      {n < 0 ? `Overdue ${-n}d · was ${formatDate(due)}` : n === 0 ? "Due today" : `Due ${formatDate(due)} · ${n} day${n === 1 ? "" : "s"}`}
    </span>
  );
}

export type MineRow = {
  id: string;
  name: string;
  companyName: string;
  stage: string | null;
  nextStep: string | null;
  nextStepDue: string | Date | null;
  minerals?: string[];
};

/** One line per mine, grouped by company: name, progress, what happens next and by when. */
export function MinesBoard({ mines, compact }: { mines: MineRow[]; compact?: boolean }) {
  const companies = [...new Set(mines.map((m) => m.companyName))];
  return (
    <div className="divide-y divide-line">
      {companies.map((c) => (
        <section key={c}>
          <h3 className="bg-sunk px-4 py-1.5 text-xs font-medium text-ink-3">{c}</h3>
          <ul className="divide-y divide-line border-t border-line">
            {mines
              .filter((m) => m.companyName === c)
              .map((m) => {
                const at = stageIndex(m.stage);
                return (
                  <li key={m.id}>
                    <Link
                      href={`/leases/${m.id}`}
                      className={cn(
                        "grid gap-x-4 gap-y-1.5 px-4 py-3 transition-colors hover:bg-sunk",
                        compact ? "grid-cols-1" : "grid-cols-1 md:grid-cols-[minmax(0,1.1fr)_10rem_minmax(0,1.6fr)]"
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-ink">{m.name}</span>
                        {!compact && m.minerals?.length ? <span className="block truncate text-xs text-ink-3">{m.minerals.slice(0, 4).join(", ")}</span> : null}
                      </span>
                      <span className="flex flex-col justify-center gap-1">
                        <StageBar stage={m.stage} />
                        <span className="text-xs font-medium text-ink-2">
                          {at >= 0 ? `${at + 1}/${LICENCE_STAGES.length} · ${LICENCE_STAGES[at].short}` : "Stage not set"}
                        </span>
                      </span>
                      <span className="min-w-0 text-sm">
                        <span className={cn("block text-ink-2", compact ? "line-clamp-1" : "line-clamp-2")}>{m.nextStep ?? "—"}</span>
                        <DueText due={m.nextStepDue} className="text-xs" />
                      </span>
                    </Link>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The full list of steps for one mine, top to bottom. */
export function StageSteps({ stage, nextStep, nextStepDue }: { stage: string | null; nextStep: string | null; nextStepDue: string | Date | null }) {
  const at = stageIndex(stage);
  return (
    <ol className="flex flex-col">
      {LICENCE_STAGES.map((s, i) => {
        const done = i < at || (s.key === "granted" && i === at);
        const now = i === at && !done;
        return (
          <li key={s.key} className="relative flex gap-3 pb-4 last:pb-0">
            {i < LICENCE_STAGES.length - 1 && <span aria-hidden className={cn("absolute left-[11px] top-6 h-[calc(100%-1.5rem)] w-px", i < at ? "bg-ok" : "bg-line")} />}
            <span
              className={cn(
                "relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                done ? "bg-ok text-white" : now ? "bg-ink text-canvas ring-4 ring-ink/10" : "border border-line-strong bg-surface text-ink-3"
              )}
            >
              {done ? <Check className="size-3.5" /> : i + 1}
            </span>
            <span className="min-w-0 pt-0.5">
              <span className={cn("block text-sm", now ? "font-semibold text-ink" : done ? "text-ink-2" : "text-ink-3")}>
                {s.label}
                {now && <span className="ml-2 rounded bg-ink px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-canvas">Now</span>}
              </span>
              {now && (
                <span className="mt-1 block text-sm text-ink-2">
                  {nextStep ?? "Next step not recorded."}
                  <DueText due={nextStepDue} className="mt-0.5 block text-xs" />
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
