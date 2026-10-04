"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action";
import { can } from "@/lib/permissions";
import { formObject, guard, UserError } from "@/server/action";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { createDocument, readUpload } from "@/server/services/documents";
import { completeTask, createTask, reassignTask, rescheduleTask, setTaskStatus } from "@/server/services/tasks";

/** "2026-10-12" + "17:00" in Pakistan time → Date. */
function pkDate(date: string, time = "17:00") {
  const d = new Date(`${date}T${time}:00+05:00`);
  if (Number.isNaN(d.getTime())) throw new UserError("That date is not valid.");
  return d;
}

const NewTask = z.object({
  title: z.string().min(3, "Give the task a clear title").max(200),
  description: z.string().max(4000).optional(),
  kind: z.enum(["action", "committee", "submission", "payment", "renewal", "filing", "followup", "inspection"]),
  priority: z.enum(["low", "normal", "high", "critical"]),
  ownerId: z.string().uuid("Choose who owns this"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a due date"),
  dueTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  companyId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  correspondenceId: z.string().uuid().optional(),
  leaseId: z.string().uuid().optional(),
  requiresProof: z.string().optional(),
});

export async function createTaskAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return guard(async () => {
    const { ctx } = await requireUser("tasks.manage");
    const i = NewTask.parse(formObject(fd));
    const task = await withCtx(ctx, (tx) =>
      createTask(tx, ctx, {
        title: i.title,
        description: i.description,
        kind: i.kind,
        priority: i.priority,
        ownerId: i.ownerId,
        dueAt: pkDate(i.dueDate, i.dueTime),
        companyId: i.companyId ?? null,
        departmentId: i.departmentId ?? null,
        correspondenceId: i.correspondenceId ?? null,
        leaseId: i.leaseId ?? null,
        requiresProof: i.requiresProof === "on",
      })
    );
    revalidatePath("/", "layout");
    return ok(`Task ${task!.ref} created and assigned.`, { id: task!.id });
  });
}

export async function completeTaskAction(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { session, ctx } = await requireUser();
    const id = z.string().uuid().parse(fd.get("id"));
    const note = (fd.get("note") as string | null)?.trim() || null;
    const file = fd.get("proof") as File | null;

    await withCtx(ctx, async (tx) => {
      const [t] = await tx`select owner_id, company_id, correspondence_id, lease_id, title, ref from tasks where id = ${id}`;
      if (!t) throw new UserError("Task not found.");
      if (t.ownerId !== session.user.id && !can(session.user.role, "tasks.manage")) {
        throw new UserError("Only the owner or a manager can close this task.");
      }
      let proofId: string | null = null;
      if (file && file.size > 0) {
        const upload = await readUpload(file);
        proofId = await createDocument(tx, ctx, upload, {
          title: `Proof — ${t.ref} ${t.title}`.slice(0, 200),
          category: "proof_of_completion",
          confidentiality: "internal",
          companyId: t.companyId,
          leaseId: t.leaseId,
          correspondenceId: t.correspondenceId,
          tags: ["proof", t.ref.toLowerCase()],
        });
      }
      await completeTask(tx, ctx, id, proofId, note);
    });
    revalidatePath("/", "layout");
    return ok("Task closed. The CEO has been told it is done.");
  });
}

export async function reassignAction(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("tasks.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const ownerId = z.string().uuid("Choose a person").parse(fd.get("ownerId"));
    await withCtx(ctx, (tx) => reassignTask(tx, ctx, id, ownerId));
    revalidatePath("/", "layout");
    return ok("Reassigned. The new owner has been notified.");
  });
}

export async function rescheduleAction(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("tasks.manage");
    const i = z
      .object({
        id: z.string().uuid(),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the new date"),
        dueTime: z.string().optional(),
        reason: z.string().min(5, "Give a reason: it goes on the record").max(500),
      })
      .parse(formObject(fd));
    await withCtx(ctx, (tx) => rescheduleTask(tx, ctx, i.id, pkDate(i.dueDate, i.dueTime || "17:00"), i.reason));
    revalidatePath("/", "layout");
    return ok("New deadline set. Reminders restart from the new date.");
  });
}

export async function setStatusAction(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { session, ctx } = await requireUser();
    const id = z.string().uuid().parse(fd.get("id"));
    const status = z.enum(["in_progress", "open", "cancelled"]).parse(fd.get("status"));
    if (status === "cancelled" && !can(session.user.role, "tasks.manage")) throw new UserError("Only managers can cancel tasks.");
    await withCtx(ctx, (tx) => setTaskStatus(tx, ctx, id, status, (fd.get("note") as string) || null));
    revalidatePath("/", "layout");
    return ok(status === "in_progress" ? "Marked as in progress." : status === "cancelled" ? "Task cancelled." : "Reopened.");
  });
}

export async function addTaskNote(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser();
    const id = z.string().uuid().parse(fd.get("id"));
    const note = z.string().trim().min(1, "Write a note").max(2000).parse(fd.get("note"));
    await withCtx(ctx, async (tx) => {
      const [t] = await tx`select company_id from tasks where id = ${id}`;
      if (!t) throw new UserError("Task not found.");
      await tx`insert into task_events (task_id, company_id, actor_id, type, note) values (${id}, ${t.companyId}, ${ctx.userId}, 'note', ${note})`;
    });
    revalidatePath(`/deadlines/${id}`);
    return ok("Note added.");
  });
}
