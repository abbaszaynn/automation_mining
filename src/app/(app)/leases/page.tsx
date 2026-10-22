import { FileSpreadsheet, Plus } from "lucide-react";
import { MinesBoard } from "@/components/licence-track";
import { LeaseMap } from "@/components/lease-map";
import { ActionForm, Dialog, SubmitButton } from "@/components/ui/client";
import { Button, ButtonLink, Input, PageHeader, Panel } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { importLeasesAction } from "./actions";

export const metadata = { title: "Mines & licences" };

export default async function LeasesPage() {
  const { session, ctx } = await requireUser("leases.view");
  const leases = await withCtx(
    ctx,
    (tx) => tx`
      select l.id, l.lease_no, l.name, l.status, l.minerals, l.area_hectares, l.polygon,
             l.stage, l.next_step, l.next_step_due, c.name as company_name
      from leases l join companies c on c.id = l.company_id
      where l.status <> 'relinquished'
      order by c.name, l.next_step_due nulls last, l.name`
  );
  const manage = can(session.user.role, "leases.manage");
  const totalHa = leases.reduce((a, l) => a + Number(l.areaHectares ?? 0), 0);

  return (
    <>
      <PageHeader
        title="Mines & licences"
        description={`${leases.length} mines, ${Math.round(totalHa).toLocaleString()} hectares. Open one to update its progress.`}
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
      <Panel title="Where each mine stands" description="Documents → survey map → committee → EPA NOC → agreement → EL fee → licence" bodyClassName="p-0">
        <MinesBoard
          mines={leases.map((l) => ({ id: l.id, name: l.name, companyName: l.companyName, stage: l.stage, nextStep: l.nextStep, nextStepDue: l.nextStepDue, minerals: l.minerals }))}
        />
      </Panel>

      <Panel className="mt-6" bodyClassName="p-2">
        <LeaseMap leases={leases.map((l) => ({ id: l.id, name: l.name, leaseNo: l.leaseNo, status: l.status, companyName: l.companyName, polygon: l.polygon }))} />
      </Panel>
    </>
  );
}
