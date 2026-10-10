import Link from "next/link";
import { Avatar, Badge, Dot, type Tone } from "@/components/ui/primitives";
import { cn, daysFromToday, dueLabel, formatDate, urgencyOf } from "@/lib/utils";
import { TASK_KIND_LABEL } from "@/server/services/tasks";

export type TaskRowData = {
  id: string;
  ref: string;
  title: string;
  kind: string;
  priority: string;
  status: string;
  dueAt: Date;
  completedAt: Date | null;
  escalationLevel: number;
  ownerName: string | null;
  companyName: string | null;
  authority: string | null;
};

const GROUPS: { key: string; label: string; tone: Tone; test: (n: number) => boolean }[] = [
  { key: "overdue", label: "Overdue", tone: "danger", test: (n) => n < 0 },
  { key: "today", label: "Today", tone: "warn", test: (n) => n === 0 },
  { key: "soon", label: "Next 3 days", tone: "warn", test: (n) => n >= 1 && n <= 3 },
  { key: "two", label: "Next two weeks", tone: "neutral", test: (n) => n >= 4 && n <= 14 },
  { key: "later", label: "Later", tone: "neutral", test: (n) => n > 14 },
];

export function TaskRow({ t, showOwner = true }: { t: TaskRowData; showOwner?: boolean }) {
  const u = urgencyOf(t.dueAt, t.status === "done" || t.status === "cancelled");
  return (
    <li>
      <Link href={`/deadlines/${t.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-sunk">
        <Dot tone={u === "overdue" ? "danger" : u === "today" || u === "soon" ? "warn" : u === "done" ? "ok" : "neutral"} />
        <span className="min-w-0 flex-1">
          <span className={cn("line-clamp-2 block text-base font-medium sm:line-clamp-1", t.status === "done" || t.status === "cancelled" ? "text-ink-3 line-through decoration-ink-3/40" : "text-ink")}>
            {t.title}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-3">
            <span className="tabular font-mono">{t.ref}</span>
            <span>{TASK_KIND_LABEL[t.kind] ?? t.kind}</span>
            {t.companyName && <span>· {t.companyName}</span>}
            {t.authority && <span>· {t.authority}</span>}
          </span>
        </span>
        <span className="hidden items-center gap-1.5 sm:flex">
          {t.priority === "critical" && <Badge tone="danger">Critical</Badge>}
          {t.priority === "high" && <Badge tone="warn">High</Badge>}
          {t.escalationLevel === 1 && <Badge tone="danger">With dept head</Badge>}
          {t.escalationLevel >= 2 && <Badge tone="danger">With CEO</Badge>}
          {t.status === "in_progress" && <Badge tone="info">In progress</Badge>}
        </span>
        <span
          className={cn(
            "w-32 shrink-0 text-right text-sm",
            u === "overdue" ? "font-semibold text-danger" : u === "today" || u === "soon" ? "font-medium text-warn" : "text-ink-2"
          )}
        >
          {t.status === "done" ? `Done ${formatDate(t.completedAt)}` : t.status === "cancelled" ? "Cancelled" : dueLabel(t.dueAt)}
        </span>
        {showOwner && (
          <span className="hidden w-36 shrink-0 items-center justify-end gap-2 text-sm text-ink-2 md:flex">
            <span className="truncate">{t.ownerName ?? "Unassigned"}</span>
            {t.ownerName && <Avatar name={t.ownerName} size={22} />}
          </span>
        )}
      </Link>
    </li>
  );
}

/** Open tasks grouped by how urgent they are; closed tasks as a flat list. */
export function GroupedTasks({ tasks, showOwner = true }: { tasks: TaskRowData[]; showOwner?: boolean }) {
  const open = tasks.filter((t) => t.status === "open" || t.status === "in_progress");
  const closed = tasks.filter((t) => !(t.status === "open" || t.status === "in_progress"));
  return (
    <div className="flex flex-col gap-5">
      {GROUPS.map((g) => {
        const items = open.filter((t) => g.test(daysFromToday(t.dueAt)));
        if (!items.length) return null;
        return (
          <section key={g.key} className="overflow-hidden rounded-xl border border-line bg-surface">
            <h2 className="flex items-center gap-2 border-b border-line bg-sunk px-4 py-2 text-xs font-semibold text-ink-2">
              <Dot tone={g.tone} />
              {g.label}
              <span className="tabular font-normal text-ink-3">{items.length}</span>
            </h2>
            <ul className="divide-y divide-line">
              {items.map((t) => (
                <TaskRow key={t.id} t={t} showOwner={showOwner} />
              ))}
            </ul>
          </section>
        );
      })}
      {closed.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-line bg-surface">
          <h2 className="border-b border-line bg-sunk px-4 py-2 text-xs font-semibold text-ink-2">Closed</h2>
          <ul className="divide-y divide-line">
            {closed.map((t) => (
              <TaskRow key={t.id} t={t} showOwner={showOwner} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
