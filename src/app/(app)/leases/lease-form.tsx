import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { saveLeaseAction } from "./actions";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const LICENCE_TYPE: Record<string, string> = {
  mining_lease: "Mining lease",
  exploration_licence: "Exploration licence",
  reconnaissance_licence: "Reconnaissance licence",
  prospecting_licence: "Prospecting licence",
  quarry_lease: "Quarry lease",
};

export const LEASE_STATUS: Record<string, string> = {
  applied: "Applied",
  active: "Active",
  renewal_due: "Renewal due",
  suspended: "Suspended",
  expired: "Expired",
  relinquished: "Relinquished",
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function LeaseForm({ lease, companies }: { lease?: any; companies: { id: string; name: string }[] }) {
  const d = (v: unknown) => (v ? new Date(v as string).toISOString().slice(0, 10) : "");
  return (
    <ActionForm action={saveLeaseAction} redirectTo="/leases/{id}" className="grid gap-4 sm:grid-cols-2">
      {lease && <input suppressHydrationWarning type="hidden" name="id" value={lease.id} />}
      <Field label="Licence holder" htmlFor="companyId">
        <Select id="companyId" name="companyId" defaultValue={lease?.companyId ?? ""} required>
          <option value="" disabled>
            Choose company
          </option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Licence number" htmlFor="leaseNo" hint="Exactly as on the deed.">
        <Input id="leaseNo" name="leaseNo" defaultValue={lease?.leaseNo} required />
      </Field>
      <Field label="Name" htmlFor="name" className="sm:col-span-2">
        <Input id="name" name="name" defaultValue={lease?.name} required />
      </Field>
      <Field label="Type" htmlFor="licenceType">
        <Select id="licenceType" name="licenceType" defaultValue={lease?.licenceType ?? "mining_lease"}>
          {Object.entries(LICENCE_TYPE).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Status" htmlFor="status">
        <Select id="status" name="status" defaultValue={lease?.status ?? "active"}>
          {Object.entries(LEASE_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Minerals" htmlFor="minerals" hint="Comma separated.">
        <Input id="minerals" name="minerals" defaultValue={(lease?.minerals ?? []).join(", ")} />
      </Field>
      <Field label="District / location" htmlFor="district">
        <Input id="district" name="district" defaultValue={lease?.district ?? ""} />
      </Field>
      <Field label="Area (hectares)" htmlFor="areaHectares">
        <Input id="areaHectares" name="areaHectares" type="number" step="0.01" min="0" defaultValue={lease?.areaHectares ?? ""} />
      </Field>
      <Field label="Royalty" htmlFor="royaltyRate">
        <Input id="royaltyRate" name="royaltyRate" defaultValue={lease?.royaltyRate ?? ""} />
      </Field>
      <Field label="Granted on" htmlFor="grantedOn">
        <Input id="grantedOn" name="grantedOn" type="date" defaultValue={d(lease?.grantedOn)} />
      </Field>
      <Field label="Expires on" htmlFor="expiresOn" hint="A renewal task is created 90 days before.">
        <Input id="expiresOn" name="expiresOn" type="date" defaultValue={d(lease?.expiresOn)} />
      </Field>
      <Field label="Annual fee (PKR)" htmlFor="annualFee">
        <Input id="annualFee" name="annualFee" type="number" min="0" step="100" defaultValue={lease?.annualFee ?? ""} />
      </Field>
      <Field label="Fee due in" htmlFor="feeDueMonth" hint="A payment task is created 45 days ahead.">
        <Select id="feeDueMonth" name="feeDueMonth" defaultValue={lease?.feeDueMonth ?? ""}>
          <option value="">No annual fee</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Conditions" htmlFor="conditions" className="sm:col-span-2">
        <Textarea id="conditions" name="conditions" defaultValue={lease?.conditions ?? ""} />
      </Field>
      <Field label="Internal notes" htmlFor="notes" className="sm:col-span-2">
        <Textarea id="notes" name="notes" defaultValue={lease?.notes ?? ""} className="min-h-16" />
      </Field>
      <div className="sm:col-span-2">
        <SubmitButton>{lease ? "Save changes" : "Add lease"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
