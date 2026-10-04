import { FileText, Plus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LeaseMap } from "@/components/lease-map";
import { TaskRow } from "@/components/task-list";
import { Dialog } from "@/components/ui/client";
import { Badge, Button, ButtonLink, Facts, PageHeader, Panel } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { cn, daysFromToday, formatDate, money } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { listTasks } from "@/server/queries/tasks";
import { CATEGORY_LABEL } from "@/server/services/documents";
import { LEASE_STATUS, LICENCE_TYPE, LeaseForm } from "../lease-form";

export const metadata = { title: "Lease" };

export default async function LeasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { session, ctx } = await requireUser("leases.view");
  const data = await withCtx(ctx, async (tx) => {
    const [l] = await tx`select l.*, c.name as company_name, c.legal_name from leases l join companies c on c.id = l.company_id where l.id = ${id}`;
    if (!l) return null;
    const [tasks, done, docs, letters, companies] = await Promise.all([
      listTasks(tx, { view: "open", leaseId: id }),
      listTasks(tx, { view: "done", leaseId: id, limit: 10 }),
      tx`select id, title, category, confidentiality, updated_at from documents where lease_id = ${id} and deleted_at is null order by updated_at desc`,
      tx`select id, ref, subject, received_at from correspondence where lease_id = ${id} order by received_at desc limit 10`,
      tx<{ id: string; name: string }[]>`select id, name from companies order by name`,
    ]);
    return { l, tasks, done, docs, letters, companies };
  });
  if (!data) notFound();
  const { l } = data;
  const manage = can(session.user.role, "leases.manage");
  const n = l.expiresOn ? daysFromToday(l.expiresOn) : null;

  return (
    <>
      <PageHeader
        back={{ href: "/leases", label: "Leases" }}
        title={l.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="tabular font-mono text-sm text-ink-3">{l.leaseNo}</span>
            <Badge tone={l.status === "active" ? "ok" : l.status === "renewal_due" ? "warn" : l.status === "expired" ? "danger" : "neutral"}>{LEASE_STATUS[l.status]}</Badge>
            <span>{l.legalName}</span>
          </span>
        }
        actions={
          manage && (
            <>
              <ButtonLink href={`/deadlines/new?lease=${l.id}`}>
                <Plus /> Task
              </ButtonLink>
              <Dialog title="Edit lease" wide trigger={<Button variant="primary">Edit</Button>}>
                <LeaseForm lease={l} companies={data.companies} />
              </Dialog>
            </>
          )
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-6">
          {l.polygon ? (
            <Panel bodyClassName="p-2">
              <LeaseMap leases={[{ id: l.id, name: l.name, leaseNo: l.leaseNo, status: l.status, companyName: l.companyName, polygon: l.polygon }]} focusId={l.id} height={380} />
            </Panel>
          ) : (
            <Panel>
              <p className="text-sm text-ink-3">No boundary on file. Coordinates from the deed's schedule can be added by an administrator.</p>
            </Panel>
          )}
          <Panel title="Open deadlines" bodyClassName="p-0">
            {data.tasks.length ? (
              <ul className="divide-y divide-line">
                {data.tasks.map((t) => (
                  <TaskRow key={t.id} t={t} />
                ))}
              </ul>
            ) : (
              <p className="p-4 text-sm text-ink-3">Nothing open for this lease.</p>
            )}
          </Panel>
          {data.done.length > 0 && (
            <Panel title="Recently completed" bodyClassName="p-0">
              <ul className="divide-y divide-line">
                {data.done.map((t) => (
                  <TaskRow key={t.id} t={t} />
                ))}
              </ul>
            </Panel>
          )}
          {l.conditions && (
            <Panel title="Conditions">
              <p className="whitespace-pre-line text-ink-2">{l.conditions}</p>
            </Panel>
          )}
        </div>

        <aside className="flex flex-col gap-6">
          <Panel>
            <p className="text-sm text-ink-3">Expiry</p>
            <p className={cn("text-xl font-semibold", n !== null && n < 0 ? "text-danger" : n !== null && n <= 90 ? "text-warn" : "text-ink")}>
              {l.expiresOn ? formatDate(l.expiresOn, true) : "Not recorded"}
            </p>
            {n !== null && <p className="text-sm text-ink-2">{n < 0 ? `Expired ${-n} days ago` : `${n} days left · renewal task opens 90 days before`}</p>}
            <div className="mt-4 border-t border-line pt-4">
              <Facts
                items={[
                  ["Type", LICENCE_TYPE[l.licenceType]],
                  ["Minerals", l.minerals.join(", ") || null],
                  ["Location", l.district],
                  ["Area", l.areaHectares ? `${Number(l.areaHectares).toLocaleString()} ha` : null],
                  ["Granted", l.grantedOn ? formatDate(l.grantedOn, true) : null],
                  ["Annual fee", l.annualFee ? `${money(l.annualFee, l.feeCurrency)}${l.feeDueMonth ? `, due ${new Date(2000, l.feeDueMonth - 1).toLocaleString("en", { month: "long" })}` : ""}` : null],
                  ["Royalty", l.royaltyRate],
                ]}
              />
            </div>
            {l.notes && <p className="mt-4 rounded-lg bg-sunk p-3 text-xs text-ink-2">{l.notes}</p>}
          </Panel>
          <Panel title="Documents" bodyClassName="p-0">
            {data.docs.length ? (
              <ul className="divide-y divide-line">
                {data.docs.map((d) => (
                  <li key={d.id}>
                    <Link href={`/vault/${d.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-sunk">
                      <FileText className="size-4 shrink-0 text-ink-3" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{d.title}</span>
                        <span className="block text-xs text-ink-3">{CATEGORY_LABEL[d.category] ?? d.category}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-4 text-sm text-ink-3">No documents linked yet.</p>
            )}
          </Panel>
          {data.letters.length > 0 && (
            <Panel title="Correspondence" bodyClassName="p-0">
              <ul className="divide-y divide-line">
                {data.letters.map((k) => (
                  <li key={k.id}>
                    <Link href={`/correspondence/${k.id}`} className="block px-4 py-2.5 hover:bg-sunk">
                      <span className="block truncate text-sm font-medium">{k.subject}</span>
                      <span className="block text-xs text-ink-3">
                        {k.ref} · {formatDate(k.receivedAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </aside>
      </div>
    </>
  );
}
