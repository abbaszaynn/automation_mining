import { CheckCircle2, FileText, Inbox, Map, Paperclip } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton, ActionForm, SubmitButton } from "@/components/ui/client";
import { Avatar, Badge, Facts, Field, Input, Panel, PageHeader, Select, Textarea } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { cn, dueLabel, formatDateTime, timeAgo, urgencyOf, ymd } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { lookups } from "@/server/queries/lookups";
import { TASK_KIND_LABEL } from "@/server/services/tasks";
import { addTaskNote, completeTaskAction, reassignAction, rescheduleAction, setStatusAction } from "../actions";
import { MAX_UPLOAD_MB } from "@/server/storage";

export const metadata = { title: "Task" };

const EVENT_LABEL: Record<string, string> = {
  created: "Created",
  reassigned: "Reassigned to",
  in_progress: "Started",
  open: "Reopened",
  cancelled: "Cancelled",
  rescheduled: "Rescheduled",
  reminder: "Reminder",
  escalated: "Escalated",
  done: "Completed",
  note: "Note",
};

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { session, ctx } = await requireUser("tasks.own");

  const data = await withCtx(ctx, async (tx) => {
    const [t] = await tx`
      select t.*, u.name as owner_name, c.name as company_name, d.name as department_name, cb.name as completed_by_name,
             cr.name as created_by_name, k.ref as letter_ref, k.subject as letter_subject, k.summary as letter_summary,
             a.name as authority_name, l.name as lease_name, l.lease_no, ld.name as lead_name, pd.title as proof_title
      from tasks t
      left join users u on u.id = t.owner_id
      left join users cb on cb.id = t.completed_by
      left join users cr on cr.id = t.created_by
      left join companies c on c.id = t.company_id
      left join departments d on d.id = t.department_id
      left join correspondence k on k.id = t.correspondence_id
      left join authorities a on a.id = k.authority_id
      left join leases l on l.id = t.lease_id
      left join leads ld on ld.id = t.lead_id
      left join documents pd on pd.id = t.proof_document_id
      where t.id = ${id}`;
    if (!t) return null;
    const events = await tx`
      select e.type, e.note, e.at, u.name as actor from task_events e left join users u on u.id = e.actor_id
      where e.task_id = ${id} order by e.at desc`;
    const { users } = await lookups(tx);
    return { t, events, users };
  });
  if (!data) notFound();
  const { t, events, users } = data;

  const manage = can(session.user.role, "tasks.manage");
  const isOwner = t.ownerId === session.user.id;
  const isOpen = t.status === "open" || t.status === "in_progress";
  const u = urgencyOf(t.dueAt, !isOpen);

  return (
    <>
      <PageHeader
        back={{ href: manage ? "/deadlines" : "/my-work", label: manage ? "Deadlines" : "My work" }}
        title={t.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="tabular font-mono text-sm text-ink-3">{t.ref}</span>
            <Badge>{TASK_KIND_LABEL[t.kind] ?? t.kind}</Badge>
            {t.priority === "critical" && <Badge tone="danger">Critical</Badge>}
            {t.priority === "high" && <Badge tone="warn">High priority</Badge>}
            {t.status === "done" && <Badge tone="ok">Done</Badge>}
            {t.status === "cancelled" && <Badge>Cancelled</Badge>}
            {t.status === "in_progress" && <Badge tone="info">In progress</Badge>}
            {isOpen && t.escalationLevel === 1 && <Badge tone="danger">Escalated to department head</Badge>}
            {isOpen && t.escalationLevel >= 2 && <Badge tone="danger">Escalated to CEO</Badge>}
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-6">
          {/* Due banner */}
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3",
              u === "overdue" ? "border-danger/30 bg-danger-soft" : u === "today" || u === "soon" ? "border-warn/30 bg-warn-soft" : u === "done" ? "border-ok/30 bg-ok-soft" : "border-line bg-surface"
            )}
          >
            <div>
              <p className={cn("text-lg font-semibold", u === "overdue" ? "text-danger" : u === "done" ? "text-ok" : u === "soon" || u === "today" ? "text-warn" : "text-ink")}>
                {t.status === "done" ? `Completed ${formatDateTime(t.completedAt)}` : t.status === "cancelled" ? "Cancelled" : dueLabel(t.dueAt)}
              </p>
              <p className="text-sm text-ink-2">
                {t.status === "done"
                  ? `By ${t.completedByName ?? "—"}, ${new Date(t.completedAt) <= new Date(t.dueAt) ? "on time" : "after the deadline"}. Deadline was ${formatDateTime(t.dueAt)}.`
                  : `Deadline ${formatDateTime(t.dueAt)} (Pakistan time)`}
              </p>
            </div>
            {isOpen && (isOwner || manage) && t.status === "open" && (
              <ActionButton action={setStatusAction} fields={{ id: t.id, status: "in_progress" }} size="md">
                I&apos;m working on it
              </ActionButton>
            )}
          </div>

          {t.description && (
            <Panel title="What needs doing">
              <p className="whitespace-pre-line text-base leading-relaxed text-ink-2">{t.description}</p>
            </Panel>
          )}

          {(t.letterRef || t.leaseName || t.leadName) && (
            <Panel title="Where this came from" bodyClassName="flex flex-col gap-3">
              {t.letterRef && (
                <Link href={`/correspondence/${t.correspondenceId}`} className="flex gap-3 rounded-lg border border-line p-3 hover:border-line-strong hover:bg-sunk">
                  <Inbox className="mt-0.5 size-4 shrink-0 text-ink-3" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">
                      {t.letterRef} · {t.letterSubject}
                    </span>
                    <span className="block text-xs text-ink-3">{t.authorityName}</span>
                    {t.letterSummary && <span className="mt-1 block text-sm text-ink-2">{t.letterSummary}</span>}
                  </span>
                </Link>
              )}
              {t.leaseName && (
                <Link href={`/leases/${t.leaseId}`} className="flex items-center gap-3 rounded-lg border border-line p-3 hover:border-line-strong hover:bg-sunk">
                  <Map className="size-4 text-ink-3" />
                  <span className="text-sm font-medium">
                    {t.leaseName} <span className="font-normal text-ink-3">· {t.leaseNo}</span>
                  </span>
                </Link>
              )}
              {t.leadName && (
                <Link href={`/leads/${t.leadId}`} className="flex items-center gap-3 rounded-lg border border-line p-3 hover:border-line-strong hover:bg-sunk">
                  <FileText className="size-4 text-ink-3" />
                  <span className="text-sm font-medium">Lead: {t.leadName}</span>
                </Link>
              )}
            </Panel>
          )}

          {/* Close with proof */}
          {isOpen && (isOwner || manage) && (
            <Panel
              title="Close this task"
              description={t.requiresProof ? "Attach proof: a stamped receiving copy, paid challan, minutes or a photo. The CEO is told who did it and when." : "Proof is optional for this task."}
            >
              <ActionForm action={completeTaskAction} className="flex flex-col gap-4">
                <input suppressHydrationWarning type="hidden" name="id" value={t.id} />
                <Field label={t.requiresProof ? "Proof (required)" : "Proof (optional)"} htmlFor="proof" hint={`PDF, photo, Word or Excel, up to ${MAX_UPLOAD_MB} MB. Stored encrypted in the vault.`}>
                  <Input
                    id="proof"
                    name="proof"
                    type="file"
                    required={t.requiresProof}
                    accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.txt"
                    capture="environment"
                    className="h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-sm file:font-medium file:text-ink"
                  />
                </Field>
                <Field label="What was done" htmlFor="note">
                  <Textarea id="note" name="note" placeholder="e.g. Submitted by hand to the Directorate, receiving copy attached." className="min-h-20" />
                </Field>
                <div>
                  <SubmitButton pendingLabel="Uploading…">
                    <CheckCircle2 /> Mark done
                  </SubmitButton>
                </div>
              </ActionForm>
            </Panel>
          )}

          {t.proofDocumentId && (
            <Panel title="Proof on file">
              <Link href={`/vault/${t.proofDocumentId}`} className="inline-flex items-center gap-2 text-sm font-medium text-accent-ink hover:underline">
                <Paperclip className="size-4" /> {t.proofTitle}
              </Link>
              {t.completionNote && <p className="mt-2 text-sm text-ink-2">{t.completionNote}</p>}
            </Panel>
          )}

          <Panel title="History" description="Every change, reminder and escalation, newest first.">
            <ActionForm action={addTaskNote} resetOnSuccess className="mb-4 flex gap-2">
              <input suppressHydrationWarning type="hidden" name="id" value={t.id} />
              <Input name="note" placeholder="Add a note for the record…" aria-label="Note" />
              <SubmitButton variant="secondary">Add</SubmitButton>
            </ActionForm>
            <ol className="relative flex flex-col gap-4 border-l border-line pl-5">
              {events.map((e, i) => (
                <li key={i} className="relative">
                  <span
                    className={cn(
                      "absolute -left-[25px] top-1.5 size-2.5 rounded-full border-2 border-surface",
                      e.type === "escalated" ? "bg-danger" : e.type === "done" ? "bg-ok" : e.type === "reminder" ? "bg-warn" : "bg-line-strong"
                    )}
                  />
                  <p className="text-sm text-ink">
                    <span className="font-medium">{EVENT_LABEL[e.type] ?? e.type}</span>
                    {e.note ? <span className="text-ink-2"> · {e.note}</span> : null}
                  </p>
                  <p className="text-xs text-ink-3">
                    {e.actor ?? "Automation"} · {formatDateTime(e.at)} ({timeAgo(e.at)})
                  </p>
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <aside className="flex flex-col gap-6">
          <Panel>
            <div className="mb-4 flex items-center gap-3">
              {t.ownerName ? <Avatar name={t.ownerName} size={36} /> : null}
              <div>
                <p className="text-xs text-ink-3">Owner</p>
                <p className="font-medium">{t.ownerName ?? "Unassigned"}</p>
              </div>
            </div>
            <Facts
              items={[
                ["Company", t.companyName ?? "Group-wide"],
                ["Department", t.departmentName],
                ["Type", TASK_KIND_LABEL[t.kind]],
                ["Proof", t.requiresProof ? "Required" : "Optional"],
                ["Source", { manual: "Entered by staff", ai: "Read from a letter", compliance_calendar: "Compliance calendar", lead: "Lead follow-up", lease: "Lease register" }[t.source as string] ?? t.source],
                ["Created", `${formatDateTime(t.createdAt)}${t.createdByName ? ` by ${t.createdByName}` : ""}`],
              ]}
            />
          </Panel>

          {manage && isOpen && (
            <>
              <Panel title="Reassign">
                <ActionForm action={reassignAction} className="flex gap-2">
                  <input suppressHydrationWarning type="hidden" name="id" value={t.id} />
                  <Select name="ownerId" defaultValue={t.ownerId ?? ""} aria-label="New owner" required>
                    <option value="" disabled>
                      Choose a person
                    </option>
                    {users.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                  <SubmitButton variant="secondary">Assign</SubmitButton>
                </ActionForm>
              </Panel>
              <Panel title="Reschedule" description="Only when the authority has agreed. The reason is kept on record.">
                <ActionForm action={rescheduleAction} className="flex flex-col gap-3">
                  <input suppressHydrationWarning type="hidden" name="id" value={t.id} />
                  <div className="flex gap-2">
                    <Input name="dueDate" type="date" defaultValue={ymd(t.dueAt)} required aria-label="New date" />
                    <Input name="dueTime" type="time" defaultValue="17:00" className="w-28" aria-label="Time" />
                  </div>
                  <Input name="reason" placeholder="Reason, e.g. extension letter No. …" required aria-label="Reason" />
                  <SubmitButton variant="secondary">Set new deadline</SubmitButton>
                </ActionForm>
              </Panel>
              <ActionButton action={setStatusAction} fields={{ id: t.id, status: "cancelled" }} variant="danger" size="md" confirm="Cancel this task? It stays on record.">
                Cancel task
              </ActionButton>
            </>
          )}
        </aside>
      </div>
    </>
  );
}
