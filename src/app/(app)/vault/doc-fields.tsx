import { Field, Input, Select } from "@/components/ui/primitives";
import { CATEGORIES, CATEGORY_LABEL } from "@/server/services/documents";

export const CONF: Record<string, { label: string; hint: string }> = {
  public: { label: "Public", hint: "Can appear on the website" },
  internal: { label: "Internal", hint: "All staff in the company" },
  confidential: { label: "Confidential", hint: "Staff with vault access; shareable in the data room" },
  restricted: { label: "Restricted", hint: "CEO and administrators only" },
};

type Doc = { title?: string; category?: string; confidentiality?: string; companyId?: string | null; leaseId?: string | null; tags?: string[] };

export function DocFields({
  doc = {},
  companies,
  leases,
  canRestrict,
}: {
  doc?: Doc;
  companies: { id: string; name: string }[];
  leases: { id: string; name: string }[];
  canRestrict: boolean;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Title" htmlFor="title" className="sm:col-span-2">
        <Input id="title" name="title" defaultValue={doc.title} required />
      </Field>
      <Field label="Category" htmlFor="category">
        <Select id="category" name="category" defaultValue={doc.category ?? "general"}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Who can see it" htmlFor="confidentiality">
        <Select id="confidentiality" name="confidentiality" defaultValue={doc.confidentiality ?? "internal"}>
          {Object.entries(CONF)
            .filter(([k]) => k !== "restricted" || canRestrict)
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v.label} — {v.hint}
              </option>
            ))}
        </Select>
      </Field>
      <Field label="Company" htmlFor="companyId">
        <Select id="companyId" name="companyId" defaultValue={doc.companyId ?? ""}>
          <option value="">Group-wide</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Lease" htmlFor="leaseId">
        <Select id="leaseId" name="leaseId" defaultValue={doc.leaseId ?? ""}>
          <option value="">None</option>
          {leases.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Tags" htmlFor="tags" hint="Comma separated, e.g. shigar, copper, 2026" className="sm:col-span-2">
        <Input id="tags" name="tags" defaultValue={(doc.tags ?? []).join(", ")} />
      </Field>
    </div>
  );
}
