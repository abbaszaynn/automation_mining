import { Field, Input, Select, Textarea } from "@/components/ui/primitives";

type Lead = {
  kind?: string;
  name?: string;
  entity?: string | null;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  interestedSites?: string | null;
  message?: string | null;
  estValueUsd?: string | number | null;
};

export function LeadFields({ lead = {}, withSource }: { lead?: Lead; withSource?: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Contact name" htmlFor="name">
        <Input id="name" name="name" defaultValue={lead.name} required />
      </Field>
      <Field label="Company, fund or entity" htmlFor="entity">
        <Input id="entity" name="entity" defaultValue={lead.entity ?? ""} />
      </Field>
      <Field label="Email" htmlFor="email" hint="Used to recognise repeat enquiries.">
        <Input id="email" name="email" type="email" defaultValue={lead.email ?? ""} />
      </Field>
      <Field label="Phone / WhatsApp" htmlFor="phone">
        <Input id="phone" name="phone" defaultValue={lead.phone ?? ""} />
      </Field>
      <Field label="Country" htmlFor="country">
        <Input id="country" name="country" defaultValue={lead.country ?? ""} />
      </Field>
      <Field label="Kind" htmlFor="kind">
        <Select id="kind" name="kind" defaultValue={lead.kind ?? "investor"}>
          <option value="investor">Investor (equity, JV, acquisition)</option>
          <option value="buyer">Buyer / offtaker</option>
          <option value="partner">Partner / contractor</option>
          <option value="general">General enquiry</option>
        </Select>
      </Field>
      <Field label="Sites of interest" htmlFor="interestedSites">
        <Input id="interestedSites" name="interestedSites" defaultValue={lead.interestedSites ?? ""} placeholder="e.g. Shigar copper, Gojal antimony" />
      </Field>
      <Field label="Indicated ticket (USD)" htmlFor="estValueUsd" hint="Optional. Used for pipeline value only.">
        <Input id="estValueUsd" name="estValueUsd" type="number" min="0" step="1000" defaultValue={lead.estValueUsd ? Number(lead.estValueUsd) : ""} />
      </Field>
      {withSource && (
        <Field label="How did they reach us" htmlFor="source">
          <Select id="source" name="source" defaultValue="manual">
            <option value="manual">Direct (call, email, meeting)</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="referral">Referral</option>
            <option value="event">Event / conference</option>
          </Select>
        </Field>
      )}
      <Field label="What they want" htmlFor="message" className="sm:col-span-2">
        <Textarea id="message" name="message" defaultValue={lead.message ?? ""} />
      </Field>
    </div>
  );
}
