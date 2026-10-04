import { ActionForm, SubmitButton } from "@/components/ui/client";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { requireUser } from "@/server/auth/session";
import { createLeadAction } from "../actions";
import { LeadFields } from "../lead-fields";

export const metadata = { title: "Add lead" };

export default async function NewLead() {
  await requireUser("leads.manage");
  return (
    <>
      <PageHeader back={{ href: "/leads", label: "Leads" }} title="Add a lead" description="For contacts who reached us outside the website. If the email is already on file, this is added to that lead instead of creating a duplicate." />
      <Panel className="max-w-3xl">
        <ActionForm action={createLeadAction} redirectTo="/leads/{id}" className="flex flex-col gap-5">
          <LeadFields withSource />
          <div>
            <SubmitButton>Add lead</SubmitButton>
          </div>
        </ActionForm>
      </Panel>
    </>
  );
}
