import { ShieldCheck } from "lucide-react";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionButton, ActionForm, SubmitButton } from "@/components/ui/client";
import { Badge, Facts, Field, Input, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { ok, type ActionResult } from "@/lib/action";
import { ROLE_LABEL } from "@/lib/permissions";
import { formatDateTime, timeAgo } from "@/lib/utils";
import { formObject, guard, notInDemo } from "@/server/action";
import { audit } from "@/server/audit";
import { changePassword, signOutEverywhere } from "@/server/auth/actions";
import { requireUser } from "@/server/auth/session";
import { asSystem, withCtx } from "@/server/db";

export const metadata = { title: "Account & security" };

async function savePrefs(fd: FormData): Promise<ActionResult> {
  "use server";
  return guard(async () => {
    notInDemo("Changing account preferences");
    const { session, ctx } = await requireUser();
    const o = formObject(fd);
    const phone = z.string().max(40).optional().parse(o.phone);
    const digest = o.digestHour ? z.coerce.number().int().min(0).max(23).parse(o.digestHour) : null;
    await asSystem(async (tx) => {
      await tx`
        update users set phone = ${phone ?? null}, email_alerts = ${o.emailAlerts === "on"}, whatsapp_alerts = ${o.whatsappAlerts === "on"}, digest_hour = ${digest}
        where id = ${session.user.id}`;
      await audit(tx, ctx, "user.preferences", "user", session.user.id, { email: o.emailAlerts === "on", whatsapp: o.whatsappAlerts === "on", digest });
    });
    revalidatePath("/account");
    return ok("Preferences saved.");
  });
}

export default async function AccountPage() {
  const { session, ctx } = await requireUser();
  const { me, sessions } = await withCtx(ctx, async () =>
    asSystem(async (tx) => ({
      me: (await tx`select email, phone, email_alerts, whatsapp_alerts, digest_hour, totp_enabled, password_changed_at, last_login_at, cardinality(recovery_codes) as codes from users where id = ${session.user.id}`)[0],
      sessions: await tx`select id, ip, user_agent, created_at, last_seen_at from sessions where user_id = ${session.user.id} and expires_at > now() order by last_seen_at desc`,
    }))
  );

  return (
    <>
      <PageHeader title="Account & security" description={`${session.user.name} · ${ROLE_LABEL[session.user.role]}`} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Panel title="Notifications" description="Reminders and escalations always appear in the bell. Choose the other channels.">
            <ActionForm action={savePrefs} className="flex flex-col gap-4">
              <Field label="Mobile for WhatsApp" htmlFor="phone" hint="International format. WhatsApp carries a short summary and a link only, never documents or figures.">
                <Input id="phone" name="phone" defaultValue={me.phone ?? ""} placeholder="+92 3xx xxxxxxx" />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input suppressHydrationWarning type="checkbox" name="emailAlerts" defaultChecked={me.emailAlerts} className="size-4 accent-[var(--accent)]" /> Email me reminders and assignments
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input suppressHydrationWarning type="checkbox" name="whatsappAlerts" defaultChecked={me.whatsappAlerts} className="size-4 accent-[var(--accent)]" /> WhatsApp me urgent items (deadline tomorrow, escalations, investor leads)
              </label>
              <Field label="Daily brief" htmlFor="digestHour" hint="A one-message summary of the day, Pakistan time.">
                <Select id="digestHour" name="digestHour" defaultValue={me.digestHour ?? ""} className="w-48">
                  <option value="">Off</option>
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, "0")}:00
                    </option>
                  ))}
                </Select>
              </Field>
              <div>
                <SubmitButton>Save preferences</SubmitButton>
              </div>
            </ActionForm>
          </Panel>

          <Panel title="Password" description={`Last changed ${timeAgo(me.passwordChangedAt)}. Changing it signs out your other devices.`}>
            <ActionForm action={changePassword} resetOnSuccess className="flex flex-col gap-3">
              <Field label="Current password" htmlFor="current">
                <Input id="current" name="current" type="password" autoComplete="current-password" required />
              </Field>
              <Field label="New password" htmlFor="next" hint="At least 12 characters; mix letters, numbers or symbols.">
                <Input id="next" name="next" type="password" autoComplete="new-password" minLength={12} required />
              </Field>
              <div>
                <SubmitButton variant="secondary">Change password</SubmitButton>
              </div>
            </ActionForm>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Two-factor sign-in">
            <p className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-ok" /> {me.totpEnabled ? "On, with an authenticator app." : "Not set up."}
              <Badge tone={me.codes > 3 ? "neutral" : "warn"}>{me.codes} recovery codes left</Badge>
            </p>
            <p className="mt-2 text-sm text-ink-3">Lost your phone? Use a recovery code to sign in, then ask an administrator to reset two-factor so you can enrol the new phone.</p>
          </Panel>
          <Panel title="Where you're signed in" bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {sessions.map((s) => (
                <li key={s.id} className="px-4 py-2.5 text-sm">
                  <p className="flex items-center gap-2 font-medium">
                    {describeAgent(s.userAgent)} {s.id === session.id && <Badge tone="ok">This device</Badge>}
                  </p>
                  <p className="text-xs text-ink-3">
                    {s.ip ?? "unknown IP"} · signed in {formatDateTime(s.createdAt)} · active {timeAgo(s.lastSeenAt)}
                  </p>
                </li>
              ))}
            </ul>
            {sessions.length > 1 && (
              <div className="border-t border-line p-4">
                <ActionButton action={signOutEverywhere} variant="danger" confirm="Sign out every other device?">
                  Sign out all other devices
                </ActionButton>
              </div>
            )}
          </Panel>
          <Panel title="Account">
            <Facts items={[["Email", me.email], ["Role", ROLE_LABEL[session.user.role]], ["Last sign-in", formatDateTime(me.lastLoginAt)]]} />
          </Panel>
        </div>
      </div>
    </>
  );
}

function describeAgent(ua: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return `${browser}${os ? ` on ${os}` : ""}`;
}
