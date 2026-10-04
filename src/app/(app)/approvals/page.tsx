import { CircleCheck } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Badge, EmptyState, Input, PageHeader, Panel } from "@/components/ui/primitives";
import { formatDateTime, money, timeAgo } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { decideApproval } from "./actions";

export const metadata = { title: "Approvals" };

const KIND: Record<string, string> = {
  data_room: "Data room",
  content_publish: "Website",
  expense: "Expense",
  task_extension: "Extension",
  general: "General",
};

export default async function ApprovalsPage() {
  const { ctx } = await requireUser("approvals.decide");
  const { pending, history } = await withCtx(ctx, async (tx) => ({
    pending: await tx`select a.*, u.name as requested_by_name from approvals a left join users u on u.id = a.requested_by where a.status = 'pending' order by a.created_at`,
    history: await tx`
      select a.*, u.name as requested_by_name, d.name as decided_by_name from approvals a
      left join users u on u.id = a.requested_by left join users d on d.id = a.decided_by
      where a.status <> 'pending' order by a.decided_at desc limit 50`,
  }));

  return (
    <>
      <PageHeader title="Approvals" description="Requests that need a decision from you. Approving runs the next step automatically and tells the requester." />
      <div className="flex flex-col gap-6">
        {pending.length === 0 ? (
          <EmptyState icon={<CircleCheck />} title="Nothing waiting" className="rounded-xl border border-line bg-surface">
            Restricted data-room shares and items above your limit appear here, and on WhatsApp.
          </EmptyState>
        ) : (
          pending.map((a) => (
            <Panel key={a.id}>
              <div className="flex flex-col gap-4 md:flex-row md:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Badge tone="accent">{KIND[a.kind] ?? a.kind}</Badge>
                    {a.amount && <span className="tabular font-semibold">{money(a.amount, a.currency ?? "PKR")}</span>}
                  </div>
                  <p className="mt-2 text-md font-semibold">{a.title}</p>
                  {a.detail && <p className="mt-1 text-ink-2">{a.detail}</p>}
                  <p className="mt-2 text-xs text-ink-3">
                    Requested by {a.requestedByName ?? "system"} · {timeAgo(a.createdAt)}
                  </p>
                </div>
                <ActionForm action={decideApproval} className="flex w-full flex-col gap-2 md:w-72">
                  <input suppressHydrationWarning type="hidden" name="id" value={a.id} />
                  <Input name="note" placeholder="Note (optional)" aria-label="Decision note" />
                  <div className="flex gap-2">
                    <SubmitButton variant="secondary" name="decision" value="rejected" className="flex-1">
                      Reject
                    </SubmitButton>
                    <SubmitButton name="decision" value="approved" className="flex-1">
                      Approve
                    </SubmitButton>
                  </div>
                </ActionForm>
              </div>
            </Panel>
          ))
        )}

        {history.length > 0 && (
          <Panel title="Decided" bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {history.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <Badge tone={a.status === "approved" ? "ok" : "neutral"}>{a.status === "approved" ? "Approved" : a.status === "rejected" ? "Rejected" : "Cancelled"}</Badge>
                  <span className="min-w-0 flex-1 truncate">{a.title}</span>
                  <span className="hidden text-ink-3 sm:block">
                    {a.decidedByName} · {formatDateTime(a.decidedAt)}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </>
  );
}
