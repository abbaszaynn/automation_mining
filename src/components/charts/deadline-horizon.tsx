"use client";

import Link from "next/link";
import { useState } from "react";
import { cn, daysFromToday, dueLabel, formatDate } from "@/lib/utils";

export type HorizonTask = {
  id: string;
  ref: string;
  title: string;
  dueAt: string;
  priority: string;
  ownerName: string | null;
};

/**
 * Thirty days of deadlines on one strip. Overdue work collects in its own
 * column on the left so it can never scroll out of view. Each task is one
 * mark; colour is urgency (a status, always paired with the column label),
 * never decoration.
 */
export function DeadlineHorizon({ tasks }: { tasks: HorizonTask[] }) {
  const [hover, setHover] = useState<HorizonTask | null>(null);
  const DAYS = 30;
  const overdue = tasks.filter((t) => daysFromToday(t.dueAt) < 0);
  const cols = Array.from({ length: DAYS }, (_, i) => tasks.filter((t) => daysFromToday(t.dueAt) === i));
  const max = Math.max(4, overdue.length, ...cols.map((c) => c.length));
  const today = new Date();

  const mark = (t: HorizonTask, tone: "danger" | "warn" | "neutral") => (
    <Link
      key={t.id}
      href={`/deadlines/${t.id}`}
      onMouseEnter={() => setHover(t)}
      onFocus={() => setHover(t)}
      onMouseLeave={() => setHover(null)}
      onBlur={() => setHover(null)}
      aria-label={`${t.ref} ${t.title}, ${dueLabel(t.dueAt)}`}
      className="group block py-[1px]"
    >
      <span
        className={cn(
          "block h-2.5 rounded-[3px] transition-transform duration-150 group-hover:scale-y-150 group-focus-visible:scale-y-150",
          tone === "danger" ? "bg-danger" : tone === "warn" ? "bg-warn" : "bg-ink-3/55",
          (t.priority === "critical" || t.priority === "high") && tone === "neutral" && "bg-ink-2"
        )}
      />
    </Link>
  );

  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height: `${max * 13 + 4}px` }}>
        <div className="flex h-full w-10 shrink-0 flex-col justify-end rounded-md bg-danger-soft/70 px-1 pb-0.5">
          {overdue.map((t) => mark(t, "danger"))}
        </div>
        <div className="w-px self-stretch bg-line-strong" />
        {cols.map((col, i) => {
          const weekend = [0, 6].includes(new Date(today.getTime() + i * 86400000).getDay()); // weekend columns lighter
          return (
            <div
              key={i}
              className={cn("flex h-full min-w-0 flex-1 flex-col justify-end rounded-[4px] px-[1px] pb-0.5", i === 0 && "bg-accent-soft/60", weekend && i !== 0 && "bg-surface-2/50")}
            >
              {col.map((t) => mark(t, i <= 3 ? "warn" : "neutral"))}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-[3px] text-2xs text-ink-3">
        <span className="w-10 shrink-0 text-center font-medium text-danger">Late</span>
        <span className="w-px" />
        {cols.map((_, i) => (
          <span key={i} className="tabular relative h-4 min-w-0 flex-1">
            {(i === 0 || i % 7 === 0) && (
              <span className={cn("absolute left-0 whitespace-nowrap", i === 0 && "font-medium text-accent-ink")}>
                {i === 0 ? "Today" : formatDate(new Date(today.getTime() + i * 86400000))}
              </span>
            )}
          </span>
        ))}
      </div>
      <p className="mt-3 h-5 truncate text-sm text-ink-2" aria-live="polite">
        {hover ? (
          <>
            <span className="tabular font-mono text-xs text-ink-3">{hover.ref}</span> {hover.title} ·{" "}
            <span className="font-medium text-ink">{dueLabel(hover.dueAt)}</span>
            {hover.ownerName ? ` · ${hover.ownerName}` : " · unassigned"}
          </>
        ) : (
          <span className="text-ink-3">Each bar is one deadline. Hover or tab to a bar for details; click to open it.</span>
        )}
      </p>
    </div>
  );
}
