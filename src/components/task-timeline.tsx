import Link from "next/link";
import type { TaskRowData } from "@/components/task-list";
import { cn, daysFromToday, formatDate } from "@/lib/utils";

/*
 * Deadlines as a Gantt-style chart: one row per task, grouped by mine, each bar
 * running from when the task was set to when it is due, against a line for
 * today. Colour = urgency: red overdue, amber within a week, dark otherwise.
 */

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export function TaskTimeline({ tasks }: { tasks: TaskRowData[] }) {
  const today = startOfDay(new Date());
  const dues = tasks.map((t) => startOfDay(new Date(t.dueAt)).getTime());
  // Window: a little before today (or the oldest overdue item) to just past the last deadline.
  const start = new Date(Math.max(Math.min(today.getTime() - 3 * DAY, Math.min(...dues) - 2 * DAY), today.getTime() - 30 * DAY));
  // Room after the last deadline for its date label.
  const end = new Date(Math.min(Math.max(today.getTime() + 30 * DAY, Math.max(...dues) + 12 * DAY), today.getTime() + 150 * DAY));
  const span = end.getTime() - start.getTime();
  const pos = (d: Date) => Math.min(100, Math.max(0, ((startOfDay(d).getTime() - start.getTime()) / span) * 100));

  // Week ticks (Mondays) and month labels for the header.
  const ticks: Date[] = [];
  for (let d = new Date(start); d <= end; d = new Date(d.getTime() + DAY)) if (d.getUTCDay() === 1) ticks.push(d);

  // Group by mine; tasks with no mine go under their company, then "General".
  const groups = new Map<string, TaskRowData[]>();
  for (const t of tasks) {
    const k = t.leaseName ?? t.companyName ?? "General";
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }

  const todayX = pos(today);
  // Inside a mine's group the mine's name is already the heading: "Deposit EL fee — Bagicha" → "Deposit EL fee".
  const short = (t: TaskRowData) => (t.leaseName ? t.title.replace(/\s+—\s+[^—]+$/, "").replace(/ with the Mines Department$/, "") : t.title);

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="overflow-x-auto">
        <div className="min-w-[680px]">
          {/* Header: dates */}
          <div className="grid grid-cols-[10.5rem_1fr] sm:grid-cols-[15rem_1fr] border-b border-line bg-sunk text-2xs text-ink-3">
            <div className="sticky left-0 z-20 bg-sunk px-4 py-2 font-medium">Task</div>
            <div className="relative h-8">
              {ticks.filter((d) => Math.abs(pos(d) - pos(today)) > 7).map((d) => (
                <span key={d.toISOString()} className="absolute top-0 h-full border-l border-line pl-1 pt-2" style={{ left: `${pos(d)}%` }}>
                  {formatDate(d)}
                </span>
              ))}
              <span className="absolute top-0 z-10 h-full -translate-x-1/2 pt-2" style={{ left: `${todayX}%` }}>
                <span className="rounded bg-ink px-1.5 py-0.5 font-semibold text-canvas">Today</span>
              </span>
            </div>
          </div>

          {[...groups.entries()].map(([group, items]) => (
            <section key={group}>
              <h3 className="grid grid-cols-[10.5rem_1fr] sm:grid-cols-[15rem_1fr] border-b border-line bg-sunk/60 text-xs font-medium text-ink-2">
                <span className="sticky left-0 z-20 truncate bg-sunk px-4 py-1.5">{group}</span>
                <span className="relative">
                  <span aria-hidden className="absolute inset-y-0 w-px bg-ink/40" style={{ left: `${todayX}%` }} />
                </span>
              </h3>
              <ul>
                {items.map((t) => {
                  const due = new Date(t.dueAt);
                  const n = daysFromToday(due);
                  const done = t.status === "done" || t.status === "cancelled";
                  const from = new Date(Math.min(new Date(t.createdAt ?? today).getTime(), due.getTime() - DAY));
                  const left = pos(from);
                  const right = pos(due);
                  const tone = done ? "bg-ok" : n < 0 ? "bg-danger" : n <= 7 ? "bg-warn" : "bg-ink/80";
                  return (
                    <li key={t.id} className="border-b border-line last:border-0">
                      <Link href={`/deadlines/${t.id}`} className="group grid grid-cols-[10.5rem_1fr] sm:grid-cols-[15rem_1fr] transition-colors hover:bg-sunk">
                        <span className="sticky left-0 z-20 min-w-0 bg-surface px-4 py-2 group-hover:bg-sunk">
                          <span className="block truncate text-sm font-medium text-ink" title={t.title}>
                            {short(t)}
                          </span>
                          <span className="block truncate text-xs text-ink-3">{t.ownerName ?? "Unassigned"}</span>
                        </span>
                        <span className="relative">
                          <span aria-hidden className="absolute inset-y-0 w-px bg-ink/40" style={{ left: `${todayX}%` }} />
                          <span
                            className={cn("absolute top-1/2 h-3 -translate-y-1/2 rounded-full opacity-90", tone)}
                            style={{ left: `${left}%`, width: `${Math.max(0.8, right - left)}%` }}
                          />
                          <span
                            className={cn(
                              "absolute top-1/2 -translate-y-1/2 whitespace-nowrap pl-2 text-xs",
                              n < 0 && !done ? "font-semibold text-danger" : n <= 7 && !done ? "font-medium text-warn" : "text-ink-2"
                            )}
                            style={{ left: `${right}%` }}
                          >
                            {done ? "Done" : n < 0 ? `${-n}d late` : formatDate(due)}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-2xs text-ink-3">
        <span className="flex items-center gap-1.5"><span className="h-2 w-4 rounded-full bg-danger" /> Overdue</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-4 rounded-full bg-warn" /> Due within 7 days</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-4 rounded-full bg-ink/80" /> Later</span>
        <span>Bar = from when the task was set to its deadline.</span>
      </p>
    </div>
  );
}
