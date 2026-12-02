import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Field, Input, PageHeader, Panel } from "@/components/ui/primitives";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { uploadDocument } from "../actions";
import { DocFields } from "../doc-fields";
import { MAX_UPLOAD_MB } from "@/server/storage";

export const metadata = { title: "Upload to the vault" };

export default async function UploadPage() {
  const { session, ctx } = await requireUser("vault.manage");
  const { companies, leases } = await withCtx(ctx, async (tx) => ({
    companies: await tx<{ id: string; name: string }[]>`select id, name from companies order by name`,
    leases: await tx<{ id: string; name: string }[]>`select id, name from leases order by name`,
  }));
  return (
    <>
      <PageHeader back={{ href: "/vault", label: "Vault" }} title="Upload a document" description="Files are encrypted when stored. Every view is logged." />
      <Panel className="max-w-3xl">
        <ActionForm action={uploadDocument} redirectTo="/vault/{id}" className="flex flex-col gap-5">
          <Field label="File" htmlFor="file" hint={`PDF, image, Word, Excel or text; up to ${MAX_UPLOAD_MB} MB.`}>
            <Input id="file" name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.txt" className="h-auto py-1.5" />
          </Field>
          <DocFields companies={companies} leases={leases} canRestrict={["ceo", "admin"].includes(session.user.role)} />
          <div>
            <SubmitButton pendingLabel="Encrypting and uploading…">Upload</SubmitButton>
          </div>
        </ActionForm>
      </Panel>
    </>
  );
}
