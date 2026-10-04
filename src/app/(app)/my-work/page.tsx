import { CalendarCheck2 } from "lucide-react";
import { GroupedTasks } from "@/components/task-list";
import { EmptyState, PageHeader, Tabs } from "@/components/ui/primitives";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { listTasks } from "@/server/queries/tasks";

export const metadata = { title: "My work" };

export default async function MyWork({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { session, ctx } = await requireUser();
  const { view } = await searchParams;
  const done = view === "done";
  const tasks = await withCtx(ctx, (tx) => listTasks(tx, { view: done ? "done" : "open", ownerId: session.user.id, limit: 100 }));

  return (
    <>
      <PageHeader
        title="My work"
        description="Tasks assigned to you. Open one to attach proof and close it; you get a reminder 7, 3 and 1 day before each deadline."
      />
      <Tabs
        current={done ? "/my-work?view=done" : "/my-work"}
        items={[
          { href: "/my-work", label: "To do", count: done ? undefined : tasks.length },
          { href: "/my-work?view=done", label: "Done" },
        ]}
      />
      <div className="mt-5">
        {tasks.length === 0 ? (
          <EmptyState icon={<CalendarCheck2 />} title={done ? "Nothing closed yet" : "You're all clear"} className="rounded-xl border border-line bg-surface">
            {done ? "Tasks you close with proof are listed here." : "New tasks assigned to you appear here, and you'll get a notification."}
          </EmptyState>
        ) : (
          <GroupedTasks tasks={tasks} showOwner={false} />
        )}
      </div>
    </>
  );
}
