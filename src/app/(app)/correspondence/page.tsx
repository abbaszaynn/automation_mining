import { Inbox, MailPlus } from "lucide-react";
import Link from "next/link";
import { Badge, ButtonLink, EmptyState, PageHeader, Tabs } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { formatDate } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";

export const metadata = { title: "Correspondence" };

const VIA: Record<string, string> = { post: "Post", whatsapp: "WhatsApp", email: "Email", hand: "By hand", portal: "Portal" };

export default async function CorrespondencePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { session, ctx } = await requireUser("correspondence.view");
  const { view = "open" } = await searchParams;
  const status = view === "triage" ? ["triage"] : view === "closed" ? ["closed", "archived"] : ["open"];

  const { rows, counts } = await withCtx(ctx, async (tx) => {
    const rows = await tx`
      select k.id, k.ref, k.subject, k.status, k.received_at, k.received_via, k.their_ref,
             a.short_name as authority, c.name as company_name,
             (select count(*)::int from tasks t where t.correspondence_id = k.id and t.status in ('open','in_progress')) as open_tasks,
             (select min(t.due_at) from tasks t where t.correspondence_id = k.id and t.status in ('open','in_progress')) as next_due,
             (k.ai_extraction is not null) as read
      from correspondence k
      left join authorities a on a.id = k.authority_id
      left join companies c on c.id = k.company_id
      where k.status = any(${status})
      order by k.received_at desc limit 200`;
    const [counts] = await tx`
      select count(*) filter (where status = 'triage')::int as triage, count(*) filter (where status = 'open')::int as open from correspondence`;
    return { rows, counts };
  });

  return (
    <>
      <PageHeader
        title="Correspondence"
        description="Government letters and notices. Photograph or upload a letter; the reader suggests the action, deadline and authority, and you confirm."
        actions={
          can(session.user.role, "correspondence.manage") && (
            <ButtonLink href="/correspondence/new" variant="primary">
              <MailPlus /> Log a letter
            </ButtonLink>
          )
        }
      />
      <Tabs
        current={`/correspondence?view=${view}`}
        items={[
          { href: "/correspondence?view=triage", label: "To confirm", count: counts.triage },
          { href: "/correspondence?view=open", label: "In progress", count: counts.open },
          { href: "/correspondence?view=closed", label: "Closed" },
        ]}
      />
      <div className="mt-5 overflow-hidden rounded-xl border border-line bg-surface">
        {rows.length === 0 ? (
          <EmptyState icon={<Inbox />} title={view === "triage" ? "No letters waiting" : "No letters here"}>
            {view === "triage" ? "Newly uploaded letters wait here until someone confirms the action and deadline." : "Confirmed letters with open actions show here."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/correspondence/${r.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-sunk">
                  <span className="w-24 shrink-0">
                    <span className="tabular block font-mono text-xs text-ink-3">{r.ref}</span>
                    <span className="block text-xs text-ink-3">{formatDate(r.receivedAt)}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink">{r.subject}</span>
                    <span className="block truncate text-xs text-ink-3">
                      {[r.authority, r.companyName, VIA[r.receivedVia], r.theirRef].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {r.status === "triage" && (r.read ? <Badge tone="accent">Ready to confirm</Badge> : <Badge>Reading…</Badge>)}
                  {r.status === "open" && (
                    <span className="hidden text-right text-sm text-ink-2 sm:block">
                      {r.openTasks} open {r.openTasks === 1 ? "action" : "actions"}
                      {r.nextDue && <span className="block text-xs text-ink-3">next due {formatDate(r.nextDue)}</span>}
                    </span>
                  )}
                  {r.status === "closed" && <Badge tone="ok">Done</Badge>}
                  {r.status === "archived" && <Badge>Filed</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
