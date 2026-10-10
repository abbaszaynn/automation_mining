import { CalendarCheck2, Download, Plus, Search } from "lucide-react";
import { FilterForm } from "@/components/filter-form";
import { GroupedTasks } from "@/components/task-list";
import { ButtonLink, EmptyState, Input, PageHeader, Select, Tabs } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { keywords, lookups } from "@/server/queries/lookups";
import { listTasks, type TaskFilter } from "@/server/queries/tasks";
import { TASK_KIND_LABEL } from "@/server/services/tasks";

export const metadata = { title: "Deadlines" };

type SP = { view?: string; q?: string; owner?: string; kind?: string };

export default async function DeadlinesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { session, ctx } = await requireUser("tasks.view_all");
  const sp = await searchParams;
  const view = (["open", "overdue", "week", "done", "all"].includes(sp.view ?? "") ? sp.view : "open") as TaskFilter["view"];
  const words = keywords(sp.q);

  const { tasks, people, counts } = await withCtx(ctx, async (tx) => {
    const [tasks, l, [counts]] = await Promise.all([
      listTasks(tx, { view, words, ownerId: sp.owner, kind: sp.kind }),
      lookups(tx),
      tx`select count(*) filter (where status in ('open','in_progress'))::int as open,
                count(*) filter (where status in ('open','in_progress') and due_at < now())::int as overdue,
                count(*) filter (where status in ('open','in_progress') and due_at < now() + interval '7 days')::int as week
         from tasks`,
    ]);
    return { tasks, people: l.users, counts };
  });

  const qs = (v: string) => {
    const p = new URLSearchParams();
    p.set("view", v);
    if (sp.q) p.set("q", sp.q);
    if (sp.owner) p.set("owner", sp.owner);
    if (sp.kind) p.set("kind", sp.kind);
    return `/deadlines?${p}`;
  };
  const current = qs(view!);

  return (
    <>
      <PageHeader
        title="Deadlines"
        description="Every task from government letters, leases and the compliance calendar. Owners get reminders 7, 3 and 1 day before; missed deadlines go to the department head, then to the CEO."
        actions={
          <>
            <ButtonLink href={`/deadlines/export?${new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][])}`} prefetch={false}>
              <Download /> Excel
            </ButtonLink>
            {can(session.user.role, "tasks.manage") && (
              <ButtonLink href="/deadlines/new" variant="primary">
                <Plus /> New task
              </ButtonLink>
            )}
          </>
        }
      />

      <Tabs
        current={current}
        items={[
          { href: qs("open"), label: "Open", count: counts.open },
          { href: qs("overdue"), label: "Overdue", count: counts.overdue },
          { href: qs("week"), label: "Next 7 days", count: counts.week },
          { href: qs("done"), label: "Closed" },
        ]}
      />

      <FilterForm className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-row" action="/deadlines">
        <input suppressHydrationWarning type="hidden" name="view" value={view} />
        <div className="relative col-span-2 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <Input type="search" name="q" defaultValue={sp.q} placeholder="Search: authority, lease, company, person, reference…" className="pl-9" />
        </div>
        <Select name="owner" defaultValue={sp.owner ?? ""} className="sm:w-48" aria-label="Owner">
          <option value="">Anyone</option>
          {people.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </Select>
        <Select name="kind" defaultValue={sp.kind ?? ""} className="sm:w-48" aria-label="Type">
          <option value="">All types</option>
          {Object.entries(TASK_KIND_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <button className="sr-only">Apply filters</button>
      </FilterForm>
      {words && (
        <p className="mt-3 text-sm text-ink-2">
          Showing {view === "done" ? "closed" : "open"} work matching <strong className="text-ink">{words.join(" ")}</strong> ·{" "}
          <a href={`/deadlines?view=${view}`} className="text-accent-ink hover:underline">
            Clear
          </a>
        </p>
      )}

      <div className="mt-5">
        {tasks.length === 0 ? (
          <EmptyState icon={<CalendarCheck2 />} title={words ? "Nothing matches that search" : "Nothing here"} className="rounded-xl border border-line bg-surface">
            {words ? "Try fewer words, or the authority's short name (Mines Dept, SECP, FBR)." : "When a letter is logged or a lease date approaches, its tasks appear here automatically."}
          </EmptyState>
        ) : (
          <GroupedTasks tasks={tasks} />
        )}
      </div>
    </>
  );
}
