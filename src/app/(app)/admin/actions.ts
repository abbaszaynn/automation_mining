"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action";
import { ROLES } from "@/lib/permissions";
import { formObject, guard, notInDemo, UserError } from "@/server/action";
import { audit } from "@/server/audit";
import { hashPassword } from "@/server/auth/password";
import { requireUser } from "@/server/auth/session";
import { withCtx, type Tx } from "@/server/db";
import { newApiKey } from "@/server/services/api-keys";

function tempPassword() {
  return `Dz-${randomBytes(9).toString("base64url")}-${randomBytes(2).toString("hex")}!`;
}

const UserForm = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email(),
  title: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  role: z.enum(ROLES),
  departmentId: z.string().uuid().optional(),
  allCompanies: z.string().optional(),
  digestHour: z.coerce.number().int().min(0).max(23).optional(),
  zirconixInvestorId: z.string().uuid().optional(),
});

const uuids = (fd: FormData, key: string) => fd.getAll(key).map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x));

/**
 * Investors get no company access at all: only the projects ticked for them
 * (row-level security reads user_projects) and their own Zirconix record.
 */
async function setInvestorAccess(tx: Tx, id: string, investor: boolean, fd: FormData, zirconixInvestorId: string | undefined) {
  await tx`delete from user_projects where user_id = ${id}`;
  if (!investor) {
    await tx`update users set zirconix_investor_id = null where id = ${id}`;
    return [];
  }
  const projectIds = uuids(fd, "projectIds");
  for (const p of projectIds) await tx`insert into user_projects (user_id, project_id) values (${id}, ${p})`;
  // The record can only be chosen while Zirconix is connected; otherwise keep what is there.
  if (fd.has("zirconixInvestorId")) await tx`update users set zirconix_investor_id = ${zirconixInvestorId ?? null} where id = ${id}`;
  return projectIds;
}

export async function createUserAction(fd: FormData): Promise<ActionResult<{ password: string }>> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { session, ctx } = await requireUser("team.manage");
    const i = UserForm.parse(formObject(fd));
    if (i.role === "ceo" && session.user.role !== "ceo" && session.user.role !== "admin") throw new UserError("Not allowed.");
    const investor = i.role === "investor";
    const companyIds = investor ? [] : uuids(fd, "companyIds");
    const all = !investor && i.allCompanies === "on";
    if (!investor && !all && companyIds.length === 0) throw new UserError("Choose at least one company, or give access to all.");
    if (investor && uuids(fd, "projectIds").length === 0) throw new UserError("Choose the project(s) this investor is in.");
    const password = tempPassword();
    await withCtx(ctx, async (tx) => {
      const [u] = await tx`
        insert into users ${tx({
          name: i.name, email: i.email, title: i.title ?? null, phone: i.phone ?? null, role: i.role,
          departmentId: i.departmentId ?? null, allCompanies: all, digestHour: i.digestHour ?? null,
          passwordHash: await hashPassword(password), mustChangePassword: true,
        })} returning id`;
      for (const c of all ? [] : companyIds) await tx`insert into user_companies (user_id, company_id) values (${u.id}, ${c})`;
      const projectIds = await setInvestorAccess(tx, u.id, investor, fd, i.zirconixInvestorId);
      await audit(tx, ctx, "user.created", "user", u.id, { email: i.email, role: i.role, all, companyIds, projectIds, zirconixInvestorId: i.zirconixInvestorId ?? null });
    });
    revalidatePath("/admin/team");
    return ok("Account created. Give them the one-time password in person; they set 2FA and their own password on first sign-in.", { password });
  });
}

export async function updateUserAction(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { session, ctx } = await requireUser("team.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const i = UserForm.omit({ email: true }).parse(formObject(fd));
    if (id === session.user.id && i.role !== session.user.role) throw new UserError("You can't change your own role. Ask another administrator.");
    const investor = i.role === "investor";
    const companyIds = investor ? [] : uuids(fd, "companyIds");
    const all = !investor && i.allCompanies === "on";
    await withCtx(ctx, async (tx) => {
      const [before] = await tx`select role, all_companies from users where id = ${id}`;
      await tx`
        update users set name = ${i.name}, title = ${i.title ?? null}, phone = ${i.phone ?? null}, role = ${i.role},
          department_id = ${i.departmentId ?? null}, all_companies = ${all}, digest_hour = ${i.digestHour ?? null}
        where id = ${id}`;
      await tx`delete from user_companies where user_id = ${id}`;
      for (const c of all ? [] : companyIds) await tx`insert into user_companies (user_id, company_id) values (${id}, ${c})`;
      const projectIds = await setInvestorAccess(tx, id, investor, fd, i.zirconixInvestorId);
      // Access changed: end their sessions so the new scope applies at once.
      if (before.role !== i.role || before.allCompanies !== all) await tx`delete from sessions where user_id = ${id}`;
      await audit(tx, ctx, "user.updated", "user", id, { role: { from: before.role, to: i.role }, all, companyIds, projectIds });
    });
    revalidatePath("/admin/team");
    return ok("Saved.");
  });
}

/** Leavers: access ends the same day. Sessions are destroyed immediately. */
export async function setUserStatus(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { session, ctx } = await requireUser("team.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const status = z.enum(["active", "disabled"]).parse(fd.get("status"));
    if (id === session.user.id) throw new UserError("You can't disable your own account.");
    await withCtx(ctx, async (tx) => {
      await tx`update users set status = ${status} where id = ${id}`;
      if (status === "disabled") {
        await tx`delete from sessions where user_id = ${id}`;
        const [{ n }] = await tx`select count(*)::int as n from tasks where owner_id = ${id} and status in ('open','in_progress')`;
        if (n > 0) await tx`update tasks set owner_id = null where owner_id = ${id} and status in ('open','in_progress')`;
      }
      await audit(tx, ctx, status === "disabled" ? "user.disabled" : "user.enabled", "user", id);
    });
    revalidatePath("/admin/team");
    return ok(status === "disabled" ? "Access removed and signed out everywhere. Their open tasks are now unassigned." : "Access restored.");
  });
}

export async function resetAccess(fd: FormData): Promise<ActionResult<{ password?: string }>> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { ctx } = await requireUser("team.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const what = z.enum(["password", "2fa"]).parse(fd.get("what"));
    const password = what === "password" ? tempPassword() : undefined;
    await withCtx(ctx, async (tx) => {
      if (password) await tx`update users set password_hash = ${await hashPassword(password)}, must_change_password = true, failed_logins = 0, locked_until = null where id = ${id}`;
      else await tx`update users set totp_enabled = false, totp_secret_enc = null, recovery_codes = '{}' where id = ${id}`;
      await tx`delete from sessions where user_id = ${id}`;
      await audit(tx, ctx, what === "password" ? "user.password_reset" : "user.2fa_reset", "user", id);
    });
    revalidatePath("/admin/team");
    return ok(what === "password" ? "Password reset. Give them the one-time password in person." : "Two-factor reset. They set it up again at next sign-in.", { password });
  });
}

// ── Settings ─────────────────────────────────────────────────────────────────

export async function saveWorkflowSettings(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { ctx } = await requireUser("settings.manage");
    const o = formObject(fd);
    const days = (o.reminderDays ?? "7,3,1").split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 60);
    if (!days.length) throw new UserError("Enter reminder days, e.g. 7, 3, 1.");
    const values: Record<string, unknown> = {
      "tasks.reminder_days": [...new Set(days)].sort((a, b) => b - a),
      "tasks.escalate_ceo_after_hours": z.coerce.number().int().min(1).max(720).parse(o.ceoAfterHours),
      "approvals.ceo_limit_pkr": z.coerce.number().min(0).parse(o.ceoLimit ?? 0),
      "leads.default_owner": z.string().uuid().parse(o.leadOwner),
      "compliance.default_owner": z.string().uuid().parse(o.complianceOwner),
    };
    await withCtx(ctx, async (tx) => {
      for (const [k, v] of Object.entries(values)) {
        await tx`insert into settings (key, value, updated_by) values (${k}, ${tx.json(v as never)}, ${ctx.userId}) on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
      }
      await audit(tx, ctx, "settings.updated", "settings", null, values);
    });
    revalidatePath("/admin/settings");
    return ok("Settings saved.");
  });
}

export async function saveCalendar(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { ctx } = await requireUser("settings.manage");
    const count = Number(fd.get("count") ?? 0);
    const items: Record<string, unknown>[] = [];
    for (let i = 0; i < count; i++) {
      const title = String(fd.get(`c${i}_title`) ?? "").trim();
      if (!title) continue;
      items.push(
        z.object({ key: z.string(), title: z.string().min(3), month: z.coerce.number().int().min(1).max(12), day: z.coerce.number().int().min(1).max(31), kind: z.literal("filing"), leadDays: z.coerce.number().int().min(1).max(180) })
          .parse({ key: String(fd.get(`c${i}_key`) || title.toLowerCase().replace(/[^a-z0-9]+/g, "-")), title, month: fd.get(`c${i}_month`), day: fd.get(`c${i}_day`), kind: "filing", leadDays: fd.get(`c${i}_lead`) })
      );
    }
    await withCtx(ctx, async (tx) => {
      await tx`insert into settings (key, value, updated_by) values ('compliance.calendar', ${tx.json(items as never)}, ${ctx.userId}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
      await tx`delete from settings where key = 'worker.calendar_ran'`;
      await audit(tx, ctx, "settings.calendar", "settings", null, { items: items.length });
    });
    revalidatePath("/admin/settings");
    return ok("Compliance calendar saved. New deadlines are generated within minutes.");
  });
}

export async function createApiKeyAction(fd: FormData): Promise<ActionResult<{ key: string }>> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { ctx } = await requireUser("settings.manage");
    const name = z.string().trim().min(2).max(80).parse(fd.get("name"));
    const scopes = fd.getAll("scopes").map(String).filter((s) => ["leads:write", "content:read"].includes(s));
    if (!scopes.length) throw new UserError("Choose what the key may do.");
    const k = newApiKey();
    await withCtx(ctx, async (tx) => {
      const [r] = await tx`insert into api_keys ${tx({ name, keyHash: k.hash, keyPrefix: k.prefix, scopes, createdBy: ctx.userId })} returning id`;
      await audit(tx, ctx, "apikey.created", "api_key", r.id, { name, scopes });
    });
    revalidatePath("/admin/settings");
    return ok("Key created. Copy it now: it is not shown again.", { key: k.key });
  });
}

export async function revokeApiKey(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { ctx } = await requireUser("settings.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    await withCtx(ctx, async (tx) => {
      await tx`update api_keys set revoked_at = now() where id = ${id}`;
      await audit(tx, ctx, "apikey.revoked", "api_key", id);
    });
    revalidatePath("/admin/settings");
    return ok("Key revoked. Anything using it stops working now.");
  });
}

export async function addCompany(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { ctx } = await requireUser("settings.manage");
    const i = z
      .object({ name: z.string().trim().min(2).max(120), legalName: z.string().trim().min(2).max(200), secpCuin: z.string().trim().max(30).optional(), kind: z.enum(["subsidiary", "jv"]) })
      .parse(formObject(fd));
    await withCtx(ctx, async (tx) => {
      const [parent] = await tx`select id from companies where kind = 'parent' limit 1`;
      const slug = i.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const [c] = await tx`insert into companies ${tx({ ...i, secpCuin: i.secpCuin ?? null, slug, parentId: parent?.id ?? null })} returning id`;
      await audit(tx, ctx, "company.created", "company", c.id, i);
    });
    revalidatePath("/", "layout");
    return ok("Company added. It now appears in every company filter.");
  });
}

export async function addDepartment(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { ctx } = await requireUser("settings.manage");
    const name = z.string().trim().min(2).max(80).parse(fd.get("name"));
    const headId = (fd.get("headId") as string) || null;
    await withCtx(ctx, async (tx) => {
      const [parent] = await tx`select id from companies where kind = 'parent' limit 1`;
      const [d] = await tx`insert into departments (company_id, name, head_id) values (${parent?.id ?? null}, ${name}, ${headId}) returning id`;
      await audit(tx, ctx, "department.created", "department", d.id, { name, headId });
    });
    revalidatePath("/admin/settings");
    return ok("Department added.");
  });
}

export async function setDepartmentHead(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { ctx } = await requireUser("settings.manage");
    const id = z.string().uuid().parse(fd.get("id"));
    const headId = (fd.get("headId") as string) || null;
    await withCtx(ctx, async (tx) => {
      await tx`update departments set head_id = ${headId} where id = ${id}`;
      await audit(tx, ctx, "department.head", "department", id, { headId });
    });
    revalidatePath("/admin/settings");
    return ok("Department head updated. They receive the first escalation for this department.");
  });
}

export async function clearDemoFlag(): Promise<ActionResult> {
  return guard(async () => {
    notInDemo("Changing people, access and settings");
    const { ctx } = await requireUser("settings.manage");
    await withCtx(ctx, async (tx) => {
      await tx`update settings set value = 'false'::jsonb where key = 'demo_data'`;
      await audit(tx, ctx, "settings.demo_cleared", "settings", null);
    });
    revalidatePath("/", "layout");
    return ok("Demo notice removed.");
  });
}
