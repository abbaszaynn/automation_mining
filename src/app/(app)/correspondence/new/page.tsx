import { Camera } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Field, Input, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { ymd } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { uploadLetter } from "../actions";
import { MAX_UPLOAD_MB } from "@/server/storage";

export const metadata = { title: "Log a letter" };

export default async function NewLetter() {
  const { ctx } = await requireUser("correspondence.manage");
  const companies = await withCtx(ctx, (tx) => tx`select id, name from companies order by kind = 'parent' desc, name`);
  return (
    <>
      <PageHeader back={{ href: "/correspondence", label: "Correspondence" }} title="Log a letter" description="Upload a scan or take a photo of the letter." />
      <Panel className="max-w-2xl">
        <ActionForm action={uploadLetter} redirectTo="/correspondence/{id}" className="flex flex-col gap-5">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line-strong bg-sunk px-6 py-10 text-center transition-colors hover:border-accent hover:bg-accent-soft/40">
            <Camera className="size-7 text-ink-3" />
            <span className="font-medium text-ink">Photo or scan of the letter</span>
            <span className="text-sm text-ink-3">PDF, JPG or PNG up to {MAX_UPLOAD_MB} MB. On a phone this opens the camera.</span>
            <input suppressHydrationWarning name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,.txt" capture="environment" className="mt-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-medium" />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Received on" htmlFor="receivedOn">
              <Input id="receivedOn" name="receivedOn" type="date" defaultValue={ymd(new Date())} required />
            </Field>
            <Field label="Arrived by" htmlFor="receivedVia">
              <Select id="receivedVia" name="receivedVia" defaultValue="post">
                <option value="post">Post</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
                <option value="hand">Delivered by hand</option>
                <option value="portal">Online portal</option>
              </Select>
            </Field>
            <Field label="For which company" htmlFor="companyId" hint="Leave blank if unsure; you can set it when confirming.">
              <Select id="companyId" name="companyId" defaultValue="">
                <option value="">Not sure yet</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Subject (optional)" htmlFor="subject" hint="The reader fills this in if left blank.">
              <Input id="subject" name="subject" />
            </Field>
          </div>
          <div>
            <SubmitButton pendingLabel="Uploading…">Upload and read</SubmitButton>
          </div>
        </ActionForm>
      </Panel>
    </>
  );
}
