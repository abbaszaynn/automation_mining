import { UserError } from "../action";
import { audit } from "../audit";
import type { Ctx, Tx } from "../db";
import { formatDateTime } from "@/lib/utils";
import { notify, notifyRoles } from "./notify";

export const TASK_KIND_LABEL: Record<string, string> = {
  action: "Action",
  committee: "Committee / hearing",
  submission: "Submission",
  payment: "Payment",
  renewal: "Renewal",
  filing: "Filing",
  followup: "Follow-up",
  inspection: "Inspection",
};

export type NewTask = {
  title: string;
  description?: string | null;
  kind: string;
  priority: string;
  ownerId: string | null;
  dueAt: Date;
  companyId: string | null;
  departmentId?: string | null;
  correspondenceId?: string | null;
  leaseId?: string | null;
  leadId?: string | null;
  requiresProof?: boolean;
  source?: string;
  sourceKey?: string | null;
};

export async function createTask(tx: Tx, ctx: Ctx, t: NewTask) {
  const [row] = await tx`
    insert into tasks ${tx({
      title: t.title,
      description: t.description ?? null,
      kind: t.kind,
      priority: t.priority,
      ownerId: t.ownerId,
      dueAt: t.dueAt,
      companyId: t.companyId,
      departmentId: t.departmentId ?? null,
      correspondenceId: t.correspondenceId ?? null,
      leaseId: t.leaseId ?? null,
      leadId: t.leadId ?? null,
      requiresProof: t.requiresProof ?? true,
      source: t.source ?? "manual",
      sourceKey: t.sourceKey ?? null,
      createdBy: ctx.userId,
    })}
    on conflict (source_key) do nothing
    returning id, ref`;
  if (!row) return null; // already generated (idempotent calendar runs)

  await tx`insert into task_events (task_id, company_id, actor_id, type, note) values (${row.id}, ${t.companyId}, ${ctx.userId}, 'created', null)`;
  await audit(tx, ctx, "task.created", "task", row.id, { ref: row.ref, title: t.title, due: t.dueAt.toISOString() }, t.companyId);

  if (t.ownerId && t.ownerId !== ctx.userId) {
    await notify(tx, t.ownerId, {
      kind: "task.assigned",
      title: `New task: ${t.title}`,
      body: `${row.ref} is yours. Due ${formatDateTime(t.dueAt)}. Upload proof when it is done.`,
      link: `/deadlines/${row.id}`,
      dedupe: row.id,
    });
  }
  return row as { id: string; ref: string };
}

export async function reassignTask(tx: Tx, ctx: Ctx, taskId: string, ownerId: string) {
  const [t] = await tx`update tasks set owner_id = ${ownerId} where id = ${taskId} and status in ('open','in_progress') returning id, ref, title, due_at, company_id`;
  if (!t) throw new UserError("Only open tasks can be reassigned.");
  const [owner] = await tx`select name from users where id = ${ownerId}`;
  await tx`insert into task_events (task_id, company_id, actor_id, type, note) values (${taskId}, ${t.companyId}, ${ctx.userId}, 'reassigned', ${owner?.name ?? null})`;
  await audit(tx, ctx, "task.reassigned", "task", taskId, { ownerId }, t.companyId);
  if (ownerId !== ctx.userId) {
    await notify(tx, ownerId, {
      kind: "task.assigned",
      title: `Assigned to you: ${t.title}`,
      body: `${t.ref}, due ${formatDateTime(t.dueAt)}.`,
      link: `/deadlines/${taskId}`,
      dedupe: `${taskId}:${ownerId}`,
    });
  }
}

export async function setTaskStatus(tx: Tx, ctx: Ctx, taskId: string, status: "in_progress" | "open" | "cancelled", note?: string | null) {
  const [t] = await tx`update tasks set status = ${status} where id = ${taskId} and status <> 'done' returning id, company_id`;
  if (!t) throw new UserError("That task is already closed.");
  await tx`insert into task_events (task_id, company_id, actor_id, type, note) values (${taskId}, ${t.companyId}, ${ctx.userId}, ${status}, ${note ?? null})`;
  await audit(tx, ctx, `task.${status}`, "task", taskId, { note }, t.companyId);
}

export async function rescheduleTask(tx: Tx, ctx: Ctx, taskId: string, dueAt: Date, reason: string) {
  const [before] = await tx`select due_at, company_id from tasks where id = ${taskId}`;
  if (!before) throw new UserError("Task not found.");
  await tx`update tasks set due_at = ${dueAt}, escalation_level = 0 where id = ${taskId}`;
  // New deadline, new reminder cycle.
  await tx`delete from reminder_log where task_id = ${taskId}`;
  await tx`insert into task_events (task_id, company_id, actor_id, type, note) values (${taskId}, ${before.companyId}, ${ctx.userId}, 'rescheduled', ${`${formatDateTime(before.dueAt)} → ${formatDateTime(dueAt)}: ${reason}`})`;
  await audit(tx, ctx, "task.rescheduled", "task", taskId, { from: before.dueAt, to: dueAt, reason }, before.companyId);
}

/**
 * Closing a task: proof attached, task done, CEO told what was done, by whom
 * and when. If it was the last open action on a letter, the letter closes too.
 */
export async function completeTask(tx: Tx, ctx: Ctx, taskId: string, proofDocumentId: string | null, note: string | null) {
  const [t] = await tx`select * from tasks where id = ${taskId}`;
  if (!t) throw new UserError("Task not found.");
  if (t.status === "done") throw new UserError("This task is already done.");
  if (t.requiresProof && !proofDocumentId) throw new UserError("Attach proof (a receipt, stamped copy or photo) to close this task.");

  await tx`
    update tasks set status = 'done', completed_at = now(), completed_by = ${ctx.userId},
                     proof_document_id = ${proofDocumentId}, completion_note = ${note}
    where id = ${taskId}`;
  await tx`insert into task_events (task_id, company_id, actor_id, type, note) values (${taskId}, ${t.companyId}, ${ctx.userId}, 'done', ${note})`;

  const onTime = new Date() <= new Date(t.dueAt);
  await audit(tx, ctx, "task.completed", "task", taskId, { ref: t.ref, onTime, proofDocumentId }, t.companyId);

  if (t.correspondenceId) {
    const [{ open }] = await tx`select count(*)::int as open from tasks where correspondence_id = ${t.correspondenceId} and status in ('open','in_progress')`;
    if (open === 0) await tx`update correspondence set status = 'closed' where id = ${t.correspondenceId} and status = 'open'`;
  }

  const who = ctx.label.replace(/ \(.*\)$/, "");
  await notifyRoles(tx, ["ceo"], {
    kind: "task.completed",
    title: `Done: ${t.title}`,
    body: `${t.ref} was completed by ${who} on ${formatDateTime(new Date())}${onTime ? ", on time" : ", after the deadline"}. Proof is on file.`,
    link: `/deadlines/${taskId}`,
    dedupe: taskId,
    channels: ["in_app", "whatsapp"],
  });
}
