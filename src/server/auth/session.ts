import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { asSystem, type Ctx } from "../db";
import { env } from "../env";
import { randomToken, sha256 } from "./crypto";
import { can, type Permission, type Role } from "@/lib/permissions";

export const SESSION_COOKIE = env.isProd ? "__Host-dz_session" : "dz_session";
export const SCOPE_COOKIE = "dz_scope";
const IDLE_MS = 12 * 60 * 60 * 1000; // signed out after 12h without activity
const ABSOLUTE_DAYS = 7; // and after 7 days regardless

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  title: string | null;
  role: Role;
  allCompanies: boolean;
  companyIds: string[];
  totpEnabled: boolean;
  departmentId: string | null;
  mustChangePassword: boolean;
};

export type Session = { id: string; mfaPassed: boolean; user: SessionUser };

/**
 * The visitor's address. Caddy overwrites X-Forwarded-For with the address it
 * sees. Behind Cloudflare that is Cloudflare's, so the real one comes from
 * CF-Connecting-IP — trusted only with TRUST_CLOUDFLARE, where the origin
 * refuses anything that did not come through Cloudflare (deploy/Caddyfile.cloud).
 */
export function ipFrom(h: Headers): string | null {
  return (
    (env.trustCloudflare ? h.get("cf-connecting-ip")?.trim() : null) ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip") ||
    null
  );
}

export async function clientIp(): Promise<string | null> {
  return ipFrom(await headers());
}

export async function createSession(userId: string, mfaPassed: boolean, remember = true) {
  const token = randomToken();
  const h = await headers();
  const ip = await clientIp();
  await asSystem(
    (tx) => tx`
      insert into sessions (token_hash, user_id, mfa_passed, ip, user_agent, expires_at)
      values (${sha256(token)}, ${userId}, ${mfaPassed}, ${ip}, ${h.get("user-agent")?.slice(0, 300) ?? null},
              ${new Date(Date.now() + IDLE_MS)})`
  );
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.isProd,
    sameSite: "lax",
    path: "/",
    // "Remember me" off: a browser-session cookie, gone when the browser closes.
    ...(remember ? { maxAge: ABSOLUTE_DAYS * 86400 } : {}),
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await asSystem((tx) => tx`delete from sessions where token_hash = ${sha256(token)}`);
  jar.delete(SESSION_COOKIE);
}

/** Replace the session token after a privilege change (2FA passed). */
export async function rotateSession(userId: string, mfaPassed: boolean) {
  await destroySession();
  await createSession(userId, mfaPassed);
}

export const getSession = cache(async (): Promise<Session | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const rows = await asSystem(
    (tx) => tx`
      select s.id as session_id, s.mfa_passed, s.last_seen_at,
             u.id, u.email, u.name, u.title, u.role, u.all_companies, u.totp_enabled, u.department_id, u.must_change_password,
             coalesce(array(select company_id::text from user_companies uc where uc.user_id = u.id), '{}') as company_ids
      from sessions s join users u on u.id = s.user_id
      where s.token_hash = ${sha256(token)}
        and s.expires_at > now()
        and s.created_at > now() - make_interval(days => ${ABSOLUTE_DAYS})
        and u.status = 'active'`
  );
  const r = rows[0];
  if (!r) return null;

  // Slide the idle timeout, at most once every five minutes.
  if (Date.now() - new Date(r.lastSeenAt).getTime() > 5 * 60 * 1000) {
    await asSystem(
      (tx) => tx`update sessions set last_seen_at = now(), expires_at = ${new Date(Date.now() + IDLE_MS)} where id = ${r.sessionId}`
    );
  }

  return {
    id: r.sessionId,
    mfaPassed: r.mfaPassed,
    user: {
      id: r.id,
      email: r.email,
      name: r.name,
      title: r.title,
      role: r.role,
      allCompanies: r.allCompanies,
      companyIds: r.companyIds,
      totpEnabled: r.totpEnabled,
      departmentId: r.departmentId,
      mustChangePassword: r.mustChangePassword,
    },
  };
});

/** Session that has passed the password step but may still owe 2FA. */
export async function requirePartialSession() {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

/**
 * The gate for every signed-in page and action. Returns the session and the
 * database context (role + company scope) to run queries under.
 */
export async function requireUser(permission?: Permission): Promise<{ session: Session; ctx: Ctx }> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!session.mfaPassed) {
    if (session.user.totpEnabled) redirect("/login/verify");
    if (env.require2fa) redirect("/setup/2fa");
  }
  if (session.user.mustChangePassword) redirect("/setup/password");
  if (permission && !can(session.user.role, permission)) redirect("/denied");

  const u = session.user;
  const scope = (await cookies()).get(SCOPE_COOKIE)?.value;
  const allowed = u.allCompanies || u.companyIds.includes(scope ?? "");
  const narrowed = scope && scope !== "all" && allowed;

  const ctx: Ctx = {
    userId: u.id,
    role: u.role,
    allCompanies: narrowed ? false : u.allCompanies,
    companyIds: narrowed ? [scope] : u.companyIds,
    label: `${u.name} (${u.role})`,
    ip: await clientIp(),
  };
  return { session, ctx };
}
