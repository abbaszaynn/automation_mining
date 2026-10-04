import { FileSpreadsheet, Plus } from "lucide-react";
import Link from "next/link";
import { LeaseMap } from "@/components/lease-map";
import { ActionForm, Dialog, SubmitButton } from "@/components/ui/client";
import { Badge, Button, ButtonLink, Input, PageHeader, Panel } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { cn, daysFromToday, formatDate } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { importLeasesAction } from "./actions";
import { LEASE_STATUS, LICENCE_TYPE } from "./lease-form";

export const metadata = { title: "Leases & licences" };

export default async function LeasesPage() {
  const { session, ctx } = await requireUser("leases.view");
  const { leases, demo } = await withCtx(ctx, async (tx) => ({
    leases: await tx`
      select l.id, l.lease_no, l.name, l.status, l.minerals, l.district, l.area_hectares, l.expires_on, l.licence_type, l.polygon,
             c.name as company_name,
             (select count(*)::int from tasks t where t.lease_id = l.id and t.status in ('open','in_progress')) as open_tasks
      from leases l join companies c on c.id = l.company_id
      order by l.expires_on nulls last`,
    demo: (await tx`select value from settings where key = 'demo_data'`)[0]?.value === true,
  }));
  const manage = can(session.user.role, "leases.manage");
  const totalHa = leases.reduce((a, l) => a + Number(l.areaHectares ?? 0), 0);

  return (
    <>
      <PageHeader
        title="Leases & licences"
        description={`${leases.length} licences across the group, ${Math.round(totalHa).toLocaleString()} hectares. Renewal applications and annual fees become deadlines automatically.`}
        actions={
          manage && (
            <>
              <Dialog
                title="Import from Excel"
                description="Bring in your existing register. Rows are matched by company and licence number, so importing again updates instead of duplicating."
                trigger={
                  <Button>
                    <FileSpreadsheet /> Import
                  </Button>
                }
              >
                <ActionForm action={importLeasesAction} className="flex flex-col gap-4">
                  <Input name="file" type="file" accept=".xlsx" required className="h-auto py-1.5" />
                  <p className="text-sm text-ink-2">
                    Not sure of the format?{" "}
                    <a href="/leases/template" className="font-medium text-accent-ink hover:underline">
                      Download the template
                    </a>
                    .
                  </p>
                  <SubmitButton pendingLabel="Importing…">Import</SubmitButton>
                </ActionForm>
              </Dialog>
              <ButtonLink href="/leases/new" variant="primary">
                <Plus /> Add lease
              </ButtonLink>
            </>
          )
        }
      />
      {demo && (
        <p className="mb-5 rounded-lg border border-warn/30 bg-warn-soft px-4 py-2.5 text-sm text-ink-2">
          <strong className="text-ink">Sites and boundaries are real; licence numbers, dates and fees are demo values.</strong> Enter them from the original deeds, or import your register from Excel.
        </p>
      )}

      <Panel bodyClassName="p-2">
        <LeaseMap leases={leases.map((l) => ({ id: l.id, name: l.name, leaseNo: l.leaseNo, status: l.status, companyName: l.companyName, polygon: l.polygon }))} />
      </Panel>

      <div className="mt-6 overflow-hidden rounded-xl border border-line bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-sunk text-left text-2xs uppercase tracking-wide text-ink-3">
              <tr>
                <th className="px-4 py-2 font-semibold">Lease</th>
                <th className="px-3 py-2 font-semibold">Holder</th>
                <th className="px-3 py-2 font-semibold">Minerals</th>
                <th className="px-3 py-2 text-right font-semibold">Area (ha)</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <th className="px-3 py-2 font-semibold">Expires</th>
                <th className="px-4 py-2 text-right font-semibold">Open tasks</th>
              </tr>
            </thead>
            <tbody>
              {leases.map((l) => {
                const n = l.expiresOn ? daysFromToday(l.expiresOn) : null;
                return (
                  <tr key={l.id} className="border-t border-line hover:bg-sunk">
                    <td className="px-4 py-2.5">
                      <Link href={`/leases/${l.id}`} className="font-medium text-ink hover:underline">
                        {l.name}
                      </Link>
                      <span className="block text-xs text-ink-3">
                        {l.leaseNo} · {LICENCE_TYPE[l.licenceType]}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-ink-2">{l.companyName}</td>
                    <td className="max-w-56 truncate px-3 py-2.5 text-ink-2">{l.minerals.join(", ")}</td>
                    <td className="tabular px-3 py-2.5 text-right">{l.areaHectares ? Math.round(Number(l.areaHectares)).toLocaleString() : "—"}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone={l.status === "active" ? "ok" : l.status === "renewal_due" ? "warn" : l.status === "expired" || l.status === "suspended" ? "danger" : "neutral"}>
                        {LEASE_STATUS[l.status]}
                      </Badge>
                    </td>
                    <td className={cn("px-3 py-2.5", n !== null && n < 0 ? "font-medium text-danger" : n !== null && n <= 90 ? "font-medium text-warn" : "text-ink-2")}>
                      {l.expiresOn ? formatDate(l.expiresOn, true) : "—"}
                      {n !== null && n >= 0 && n <= 180 && <span className="block text-xs">in {n} days</span>}
                    </td>
                    <td className="tabular px-4 py-2.5 text-right">{l.openTasks || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
