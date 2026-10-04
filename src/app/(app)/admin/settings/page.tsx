import { ActionButton, ActionForm, SubmitButton } from "@/components/ui/client";
import { Badge, Field, Input, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { timeAgo } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { env } from "@/server/env";
import { addCompany, addDepartment, clearDemoFlag, revokeApiKey, saveWorkflowSettings, setDepartmentHead } from "../actions";
import { CalendarEditor, NewApiKey } from "./client-parts";

export const metadata = { title: "Settings" };

const DEFAULT_CALENDAR = [
  { key: "secp-agm", title: "Hold AGM and adopt annual accounts", month: 10, day: 28, leadDays: 45 },
  { key: "secp-annual-return", title: "File annual return with SECP", month: 11, day: 27, leadDays: 30 },
  { key: "fbr-income-tax", title: "File company income tax return with FBR", month: 12, day: 31, leadDays: 45 },
];

export default async function SettingsPage() {
  const { ctx } = await requireUser("settings.manage");
  const d = await withCtx(ctx, async (tx) => {
    const settings = Object.fromEntries((await tx`select key, value from settings`).map((r) => [r.key, r.value]));
    return {
      s: settings,
      users: await tx<{ id: string; name: string; role: string }[]>`select id, name, role from users where status = 'active' order by name`,
      keys: await tx`select id, name, key_prefix, scopes, last_used_at, revoked_at, created_at from api_keys order by revoked_at nulls first, created_at desc`,
      companies: await tx`select id, name, legal_name, kind, secp_cuin from companies order by kind = 'parent' desc, name`,
      departments: await tx`select d.id, d.name, d.head_id from departments d order by d.name`,
    };
  });
  const s = d.s as Record<string, unknown>;

  return (
    <>
      <PageHeader title="Settings" description="How the automation behaves, who receives what, and the group's structure. Every change is recorded in the audit trail." />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          {s.demo_data === true && (
            <Panel title="Demo data is loaded" description="Letters, leads, people and lease dates were created for the demonstration. Replace them before go-live.">
              <ActionButton action={clearDemoFlag} confirm="Hide the demo-data notices? (Data itself is not deleted.)">
                Hide demo notices
              </ActionButton>
            </Panel>
          )}

          <Panel title="Reminders, escalation and routing">
            <ActionForm action={saveWorkflowSettings} className="grid gap-4 sm:grid-cols-2">
              <Field label="Remind owners (days before)" htmlFor="reminderDays" hint="Comma separated. The proposal's default is 7, 3, 1.">
                <Input id="reminderDays" name="reminderDays" defaultValue={((s["tasks.reminder_days"] as number[]) ?? [7, 3, 1]).join(", ")} />
              </Field>
              <Field label="Escalate to CEO after (hours overdue)" htmlFor="ceoAfterHours" hint="Department head is told the moment it is overdue.">
                <Input id="ceoAfterHours" name="ceoAfterHours" type="number" min={1} defaultValue={Number(s["tasks.escalate_ceo_after_hours"] ?? 48)} />
              </Field>
              <Field label="New website leads go to" htmlFor="leadOwner">
                <Select id="leadOwner" name="leadOwner" defaultValue={String(s["leads.default_owner"] ?? "")}>
                  {d.users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Lease and filing deadlines go to" htmlFor="complianceOwner">
                <Select id="complianceOwner" name="complianceOwner" defaultValue={String(s["compliance.default_owner"] ?? "")}>
                  {d.users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="CEO approval limit (PKR)" htmlFor="ceoLimit" hint="Expenses above this need the CEO (finance module, Phase 2).">
                <Input id="ceoLimit" name="ceoLimit" type="number" min={0} step={1000} defaultValue={Number(s["approvals.ceo_limit_pkr"] ?? 500000)} />
              </Field>
              <div className="flex items-end">
                <SubmitButton>Save</SubmitButton>
              </div>
            </ActionForm>
          </Panel>

          <Panel title="Compliance calendar" description="Statutory filings generated as deadlines for every company each year. These are editable defaults: confirm the dates with your company secretary.">
            <CalendarEditor items={(s["compliance.calendar"] as typeof DEFAULT_CALENDAR) ?? DEFAULT_CALENDAR} />
          </Panel>

          <Panel title="Departments" description="The head receives the first escalation for overdue work in their department." bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {d.departments.map((dep) => (
                <li key={dep.id} className="px-4 py-2.5">
                  <ActionForm action={setDepartmentHead} className="flex items-center gap-2">
                    <input suppressHydrationWarning type="hidden" name="id" value={dep.id} />
                    <span className="flex-1 text-sm font-medium">{dep.name}</span>
                    <Select name="headId" defaultValue={dep.headId ?? ""} className="h-8 w-44 text-sm" aria-label={`Head of ${dep.name}`}>
                      <option value="">No head</option>
                      {d.users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </Select>
                    <SubmitButton variant="ghost" size="sm">
                      Set
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
            <ActionForm action={addDepartment} resetOnSuccess className="flex gap-2 border-t border-line p-4">
              <Input name="name" placeholder="New department" required aria-label="Department name" />
              <SubmitButton variant="secondary">Add</SubmitButton>
            </ActionForm>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Group companies" bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {d.companies.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{c.name}</span>
                    <span className="block text-xs text-ink-3">
                      {c.legalName}
                      {c.secpCuin ? ` · CUIN ${c.secpCuin}` : ""}
                    </span>
                  </span>
                  <Badge tone={c.kind === "parent" ? "accent" : "neutral"}>{c.kind === "parent" ? "Parent" : c.kind === "jv" ? "Joint venture" : "Subsidiary"}</Badge>
                </li>
              ))}
            </ul>
            <ActionForm action={addCompany} resetOnSuccess className="grid gap-2 border-t border-line p-4 sm:grid-cols-2">
              <Input name="name" placeholder="Short name" required aria-label="Short name" />
              <Input name="legalName" placeholder="Legal name (Pvt) Ltd" required aria-label="Legal name" />
              <Input name="secpCuin" placeholder="SECP CUIN (optional)" aria-label="SECP CUIN" />
              <Select name="kind" defaultValue="subsidiary" aria-label="Kind">
                <option value="subsidiary">Subsidiary</option>
                <option value="jv">Joint venture</option>
              </Select>
              <div className="sm:col-span-2">
                <SubmitButton variant="secondary">Add company</SubmitButton>
              </div>
            </ActionForm>
          </Panel>

          <Panel title="API keys" description="Used by gbmines.com to send leads and read published content. Keys are stored hashed." bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {d.keys.map((k) => (
                <li key={k.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{k.name}</span>
                    <span className="block font-mono text-xs text-ink-3">
                      dzk_{k.keyPrefix}… · {k.scopes.join(", ")} · {k.lastUsedAt ? `used ${timeAgo(k.lastUsedAt)}` : "never used"}
                    </span>
                  </span>
                  {k.revokedAt ? (
                    <Badge>Revoked</Badge>
                  ) : (
                    <ActionButton action={revokeApiKey} fields={{ id: k.id }} variant="danger" confirm={`Revoke ${k.name}? The website stops sending leads until a new key is set.`}>
                      Revoke
                    </ActionButton>
                  )}
                </li>
              ))}
            </ul>
            <div className="border-t border-line p-4">
              <NewApiKey />
            </div>
          </Panel>

          <Panel title="Integrations" description="Configured on the server in the .env file. Shown here for reference.">
            <ul className="flex flex-col gap-2 text-sm">
              {[
                ["Email (SMTP)", !!env.smtpUrl],
                ["WhatsApp Business API", !!(env.whatsappToken && env.whatsappPhoneId)],
                ["Letter reading model (Ollama)", env.aiProvider === "ollama"],
                ["OCR (English + Urdu)", env.ocrEnabled],
                ["Website instant refresh", !!env.websiteRevalidateUrl],
              ].map(([label, on]) => (
                <li key={label as string} className="flex items-center justify-between">
                  {label}
                  {on ? <Badge tone="ok">On</Badge> : <Badge tone="warn">Not configured · messages are logged only</Badge>}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}
