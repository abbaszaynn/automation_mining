import { PageHeader, Panel } from "@/components/ui/primitives";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { LeaseForm } from "../lease-form";

export const metadata = { title: "Add lease" };

export default async function NewLease() {
  const { ctx } = await requireUser("leases.manage");
  const companies = await withCtx(ctx, (tx) => tx<{ id: string; name: string }[]>`select id, name from companies order by name`);
  return (
    <>
      <PageHeader back={{ href: "/leases", label: "Leases" }} title="Add a lease or licence" />
      <Panel className="max-w-3xl">
        <LeaseForm companies={companies} />
      </Panel>
    </>
  );
}
