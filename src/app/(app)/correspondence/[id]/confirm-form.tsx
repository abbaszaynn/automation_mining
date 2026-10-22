"use client";

import { Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Badge, Button, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { confirmLetter } from "../actions";

type Opt = { id: string; name: string };
type Extraction = {
  subject: string | null;
  authority: string | null;
  theirRef: string | null;
  letterDate: string | null;
  summary: string | null;
  actions: { title: string; dueDate: string | null; kind: string }[];
  engine: string;
  confidence: string;
} | null;

const KINDS: [string, string][] = [
  ["action", "Action"],
  ["submission", "Submission"],
  ["committee", "Committee / hearing"],
  ["payment", "Payment"],
  ["filing", "Filing"],
  ["renewal", "Renewal"],
  ["inspection", "Inspection"],
];

export function ConfirmLetterForm({
  id,
  subject,
  companyId,
  leaseId,
  extraction,
  authorities,
  companies,
  leases,
  users,
  defaultOwner,
}: {
  id: string;
  subject: string;
  companyId: string | null;
  leaseId?: string | null;
  extraction: Extraction;
  authorities: (Opt & { shortName: string | null })[];
  companies: Opt[];
  leases: (Opt & { companyId: string })[];
  users: Opt[];
  defaultOwner: string;
}) {
  const ex = extraction;
  const guessAuthority =
    authorities.find((a) => ex?.authority && (a.name === ex.authority || ex.authority.toLowerCase().includes((a.shortName ?? "~~").toLowerCase())))?.id ?? "";
  const [rows, setRows] = useState(
    ex?.actions?.length ? ex.actions.map((a) => ({ ...a, ownerId: defaultOwner })) : [{ title: "", dueDate: null as string | null, kind: "action", ownerId: defaultOwner }]
  );
  const [company, setCompany] = useState(companyId ?? "");

  return (
    <ActionForm action={confirmLetter} className="flex flex-col gap-4">
      <input suppressHydrationWarning type="hidden" name="id" value={id} />
      <input suppressHydrationWarning type="hidden" name="actionCount" value={rows.length} />
      {ex && (
        <p className="flex items-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-sm text-accent-ink">
          <Sparkles className="size-4" />
          {ex.engine === "ollama" ? "Read by the on-server AI model." : "Read by the rule-based reader."} Check every field before confirming.
          <Badge tone={ex.confidence === "high" ? "ok" : ex.confidence === "medium" ? "warn" : "neutral"} className="ml-auto">
            {ex.confidence} confidence
          </Badge>
        </p>
      )}
      <Field label="Subject" htmlFor="subject">
        <Input id="subject" name="subject" defaultValue={ex?.subject ?? (subject === "Reading letter…" ? "" : subject)} required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="From" htmlFor="authorityId">
          <Select id="authorityId" name="authorityId" defaultValue={guessAuthority}>
            <option value="">Other / not listed</option>
            {authorities.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Their reference" htmlFor="theirRef">
          <Input id="theirRef" name="theirRef" defaultValue={ex?.theirRef ?? ""} />
        </Field>
        <Field label="Letter date" htmlFor="letterDate">
          <Input id="letterDate" name="letterDate" type="date" defaultValue={ex?.letterDate ?? ""} />
        </Field>
        <Field label="Company" htmlFor="companyId">
          <Select id="companyId" name="companyId" value={company} onChange={(e) => setCompany(e.target.value)}>
            <option value="">Group-wide</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Lease concerned" htmlFor="leaseId">
          <Select id="leaseId" name="leaseId" defaultValue={leaseId ?? ""}>
            <option value="">None</option>
            {leases
              .filter((l) => !company || l.companyId === company)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Priority" htmlFor="priority">
          <Select id="priority" name="priority" defaultValue="high">
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="critical">Critical</option>
          </Select>
        </Field>
      </div>
      <Field label="Summary" htmlFor="summary" hint="One or two sentences. This is what the CEO reads.">
        <Textarea id="summary" name="summary" defaultValue={ex?.summary ?? ""} className="min-h-20" />
      </Field>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium text-ink">Actions required</legend>
        {rows.map((r, i) => (
          <div key={i} className="grid gap-2 rounded-lg border border-line bg-sunk p-3 sm:grid-cols-[9.75rem_minmax(0,1fr)_minmax(0,1fr)_2.25rem]">
            <Input name={`a${i}_title`} defaultValue={r.title} placeholder="What must be done" required aria-label="Action" className="sm:col-span-4" />
            <Input name={`a${i}_due`} type="date" defaultValue={r.dueDate ?? ""} required aria-label="Due date" />
            <Select name={`a${i}_owner`} defaultValue={r.ownerId} aria-label="Owner">
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
            <Select name={`a${i}_kind`} defaultValue={r.kind} aria-label="Type">
              {KINDS.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              variant="ghost"
              className="px-0"
              aria-label="Remove action"
              disabled={rows.length === 1}
              onClick={() => setRows(rows.filter((_, j) => j !== i))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <div>
          <Button type="button" size="sm" variant="quiet" onClick={() => setRows([...rows, { title: "", dueDate: null, kind: "action", ownerId: defaultOwner }])}>
            <Plus /> Add another action
          </Button>
        </div>
      </fieldset>
      <div className="flex gap-2 border-t border-line pt-4">
        <SubmitButton pendingLabel="Creating tasks…">Confirm and assign</SubmitButton>
      </div>
    </ActionForm>
  );
}
