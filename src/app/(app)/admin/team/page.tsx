import { ShieldAlert, ShieldCheck, UserPlus } from "lucide-react";
import { Dialog } from "@/components/ui/client";
import { Avatar, Badge, Button, PageHeader } from "@/components/ui/primitives";
import { ROLE_LABEL, type Role } from "@/lib/permissions";
import { cn, timeAgo } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { zirconix } from "@/server/zirconix";
import { ResetButtons } from "./reset-buttons";
import { UserForm } from "./user-form";

export const metadata = { title: "People & access" };

export default async function TeamPage() {
  const { session, ctx } = await requireUser("team.manage");
  const { users, companies, departments, projects } = await withCtx(ctx, async (tx) => ({
    users: await tx`
      select u.id, u.name, u.email, u.title, u.phone, u.role, u.department_id, u.all_companies, u.digest_hour, u.status,
             u.totp_enabled, u.last_login_at, u.locked_until, u.must_change_password, d.name as department_name, u.zirconix_investor_id,
             coalesce(array(select project_id::text from user_projects up where up.user_id = u.id), '{}') as project_ids,
             coalesce(array(select p.name from user_projects up join projects p on p.id = up.project_id where up.user_id = u.id), '{}') as project_names,
             coalesce(array(select company_id::text from user_companies uc where uc.user_id = u.id), '{}') as company_ids,
             coalesce(array(select c.name from user_companies uc join companies c on c.id = uc.company_id where uc.user_id = u.id), '{}') as company_names,
             (select count(*)::int from sessions s where s.user_id = u.id and s.expires_at > now()) as sessions
      from users u left join departments d on d.id = u.department_id
      order by u.status, u.name`,
    companies: await tx<{ id: string; name: string }[]>`select id, name from companies order by name`,
    departments: await tx<{ id: string; name: string }[]>`select id, name from departments order by name`,
    projects: await tx<{ id: string; name: string }[]>`select id, name from projects order by name`,
  }));
  // Investor records live in Zirconix; null when it isn't connected.
  const zx = await zirconix((zx) => zx<{ id: string; name: string }[]>`select id, name from ops.investors order by name`);
  const investors = zx.ok ? zx.data : null;
  const lists = { companies, departments, projects, investors };
  const no2fa = users.filter((u) => u.status === "active" && !u.totpEnabled).length;

  return (
    <>
      <PageHeader
        title="People & access"
        description="Who can sign in, and what they can see."
        actions={
          <Dialog
            title="Add a person"
            wide
            trigger={
              <Button variant="primary">
                <UserPlus /> Add person
              </Button>
            }
          >
            <UserForm {...lists} />
          </Dialog>
        }
      />
      {no2fa > 0 && (
        <p className="mb-5 flex items-center gap-2 rounded-lg border border-warn/30 bg-warn-soft px-4 py-2.5 text-sm text-ink-2">
          <ShieldAlert className="size-4 text-warn" /> {no2fa} active {no2fa === 1 ? "account has" : "accounts have"} not set up two-factor yet. They will be made to on next sign-in.
        </p>
      )}
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <ul className="divide-y divide-line">
          {users.map((u) => (
            <li key={u.id} className={cn("flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center", u.status === "disabled" && "opacity-60")}>
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={u.name} size={34} />
                <div className="min-w-0">
                  <p className="font-medium text-ink">
                    {u.name} {u.id === session.user.id && <span className="text-xs font-normal text-ink-3">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-ink-3">
                    {u.email}
                    {u.title ? ` · ${u.title}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 lg:w-[22rem]">
                <Badge tone={u.role === "ceo" || u.role === "admin" ? "accent" : "neutral"}>{ROLE_LABEL[u.role as Role]}</Badge>
                {u.role === "investor" ? (
                  <Badge>{u.projectNames.join(", ") || "No project"}</Badge>
                ) : (
                  <Badge>{u.allCompanies ? "All companies" : u.companyNames.join(", ") || "No company"}</Badge>
                )}
                {u.totpEnabled ? (
                  <Badge tone="ok">
                    <ShieldCheck className="size-3" /> 2FA
                  </Badge>
                ) : (
                  <Badge tone="warn">No 2FA yet</Badge>
                )}
                {u.status === "disabled" && <Badge tone="danger">Disabled</Badge>}
                {u.lockedUntil && new Date(u.lockedUntil) > new Date() && <Badge tone="danger">Locked</Badge>}
              </div>
              <p className="text-xs text-ink-3 lg:w-32">
                {u.lastLoginAt ? `Signed in ${timeAgo(u.lastLoginAt)}` : "Never signed in"}
                {u.sessions > 0 && <span className="block">{u.sessions} active session(s)</span>}
              </p>
              <div className="flex flex-wrap gap-1">
                <Dialog title={`Edit ${u.name}`} wide trigger={<Button size="sm">Edit</Button>}>
                  <UserForm
                    user={{
                      id: u.id, name: u.name, email: u.email, title: u.title, phone: u.phone, role: u.role, departmentId: u.departmentId, allCompanies: u.allCompanies,
                      companyIds: u.companyIds, digestHour: u.digestHour, zirconixInvestorId: u.zirconixInvestorId, projectIds: u.projectIds,
                    }}
                    {...lists}
                  />
                </Dialog>
                {u.id !== session.user.id && <ResetButtons id={u.id} name={u.name} status={u.status} />}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
