"use client";

import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { recordStatement } from "./actions";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());

export function StatementForm({ accounts, accountId }: { accounts: { id: string; name: string }[]; accountId?: string }) {
  return (
    <ActionForm action={recordStatement} className="flex flex-col gap-4">
      <Field label="Account" htmlFor="accountId">
        <Select id="accountId" name="accountId" defaultValue={accountId ?? ""} required>
          <option value="">Choose…</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Statement date" htmlFor="statementDate" hint="The date the closing balance is for.">
          <Input id="statementDate" name="statementDate" type="date" defaultValue={today()} max={today()} required />
        </Field>
        <Field label="Closing balance (PKR)" htmlFor="balance" hint="Exactly as printed on the statement.">
          <Input id="balance" name="balance" type="number" step="0.01" inputMode="decimal" required />
        </Field>
      </div>
      <Field label="Statement (PDF or photo)" htmlFor="file" hint="Kept with this entry. Only finance and the executives can open it.">
        <Input id="file" name="file" type="file" accept="application/pdf,image/*" required />
      </Field>
      <Field label="Note (optional)" htmlFor="note">
        <Textarea id="note" name="note" className="min-h-16" placeholder="e.g. Includes a cheque not yet cleared" />
      </Field>
      <p className="text-xs text-ink-3">
        On saving, Zirconix&apos;s balance for the same date is recorded next to it. Any difference is flagged on this page until a later statement matches.
      </p>
      <div>
        <SubmitButton pendingLabel="Checking…">Save statement balance</SubmitButton>
      </div>
    </ActionForm>
  );
}
