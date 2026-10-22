import type { Tx } from "../db";
import type { TaskRowData } from "@/components/task-list";

export type TaskFilter = {
  view?: "open" | "overdue" | "week" | "done" | "all";
  ownerId?: string;
  kind?: string;
  words?: string[] | null;
  leaseId?: string;
  limit?: number;
};

export async function listTasks(tx: Tx, f: TaskFilter): Promise<TaskRowData[]> {
  const view = f.view ?? "open";
  const like = (f.words ?? []).map((w) => `%${w.replace(/[%_\\]/g, (m) => "\\" + m)}%`);
  return tx<TaskRowData[]>`
    select t.id, t.ref, t.title, t.kind, t.priority, t.status, t.due_at, t.completed_at, t.escalation_level,
           t.created_at, u.name as owner_name, c.name as company_name, a.short_name as authority, l.name as lease_name
    from tasks t
    left join users u on u.id = t.owner_id
    left join companies c on c.id = t.company_id
    left join correspondence k on k.id = t.correspondence_id
    left join authorities a on a.id = k.authority_id
    left join leases l on l.id = t.lease_id
    where true
      ${view === "open" ? tx`and t.status in ('open','in_progress')` : tx``}
      ${view === "overdue" ? tx`and t.status in ('open','in_progress') and t.due_at < now()` : tx``}
      ${view === "week" ? tx`and t.status in ('open','in_progress') and t.due_at < now() + interval '7 days'` : tx``}
      ${view === "done" ? tx`and t.status in ('done','cancelled')` : tx``}
      ${f.ownerId ? tx`and t.owner_id = ${f.ownerId}` : tx``}
      ${f.kind ? tx`and t.kind = ${f.kind}` : tx``}
      ${f.leaseId ? tx`and t.lease_id = ${f.leaseId}` : tx``}
      ${like.length
        ? tx`and ${like}::text[] <@ array(
              select w from unnest(${like}::text[]) w
              where concat_ws(' ', t.title, t.ref, t.description, a.name, a.short_name, c.name, u.name, k.subject, k.their_ref, l.name) ilike w)`
        : tx``}
    order by ${view === "done" ? tx`t.completed_at desc nulls last` : tx`t.due_at`}
    limit ${f.limit ?? 300}`;
}
