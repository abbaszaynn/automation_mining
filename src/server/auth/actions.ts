"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/action";
import { guard, notInDemo, UserError } from "../action";
import { audit } from "../audit";
import { asSystem, SYSTEM } from "../db";
import { env } from "../env";
import { sha256 } from "./crypto";
import { burnPasswordCheck, hashPassword, passwordProblem, verifyPassword } from "./password";
import { clientIp, createSession, destroySession, getSession, requirePartialSession, requireUser, rotateSession } from "./session";
import { checkTotp, newRecoveryCodes, newTotpSecret, openTotpSecret, sealTotpSecret } from "./totp";

const MAX_ACCOUNT_FAILURES = 5;
const LOCK_MINUTES = 15;
const MAX_IP_FAILURES = 25;

function safeNext(next: string | undefined) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export async function signIn(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const email = String(fd.get("email") ?? "").trim().toLowerCase();
    const password = String(fd.get("password") ?? "");
    const next = safeNext(String(fd.get("next") ?? "") || undefined);
    if (!email || !password) return fail("Enter your email and password.");

    const ip = await clientIp();
    const ctx = { ...SYSTEM, label: email, ip };

    const outcome = await asSystem(async (tx) => {
      const [{ n }] = await tx`
        select count(*)::int as n from login_attempts
        where ip = ${ip} and not success and at > now() - interval '15 minutes'`;
      if (n >= MAX_IP_FAILURES) return { kind: "throttled" as const };

      const [user] = await tx`
        select id, password_hash, status, locked_until, failed_logins, totp_enabled
        from users where lower(email) = ${email}`;

      if (!user) {
        await burnPasswordCheck(password);
        await tx`insert into login_attempts (email, ip, success) values (${email}, ${ip}, false)`;
        return { kind: "bad" as const };
      }
      if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) return { kind: "locked" as const, until: user.lockedUntil };

      const good = user.status === "active" && (await verifyPassword(user.passwordHash, password));
      await tx`insert into login_attempts (email, ip, success) values (${email}, ${ip}, ${good})`;

      if (!good) {
        const failures = user.failedLogins + 1;
        // Demo accounts are shared: one visitor's typos must not lock out the rest.
        const lock = failures >= MAX_ACCOUNT_FAILURES && !env.demoMode;
        await tx`
          update users set failed_logins = ${lock ? 0 : failures},
                           locked_until = ${lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null}
          where id = ${user.id}`;
        await audit(tx, ctx, lock ? "auth.locked" : "auth.failed", "user", user.id, { ip });
        return { kind: lock ? ("locked" as const) : ("bad" as const) };
      }

      await tx`update users set failed_logins = 0, locked_until = null, last_login_at = now() where id = ${user.id as string}`;
      await audit(tx, { ...ctx, userId: user.id }, "auth.password_ok", "user", user.id, { ip });
      return { kind: "ok" as const, userId: user.id as string, totp: user.totpEnabled as boolean };
    });

    if (outcome.kind === "throttled") return fail("Too many attempts from this network. Wait 15 minutes and try again.");
    if (outcome.kind === "locked") return fail(`This account is locked for ${LOCK_MINUTES} minutes after repeated failed attempts.`);
    if (outcome.kind !== "ok") return fail("That email and password do not match an active account.");

    const mfaPassed = !outcome.totp && !env.require2fa;
    await createSession(outcome.userId, mfaPassed, fd.get("remember") === "on");
    if (outcome.totp) redirect(`/login/verify?next=${encodeURIComponent(next)}`);
    if (env.require2fa) redirect("/setup/2fa");
    redirect(next);
  });
}

export async function verifySecondFactor(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const session = await requirePartialSession();
    const code = String(fd.get("code") ?? "").trim();
    const next = safeNext(String(fd.get("next") ?? "") || undefined);
    const ip = await clientIp();

    const passed = await asSystem(async (tx) => {
      const [{ n }] = await tx`
        select count(*)::int as n from login_attempts
        where email = ${"2fa:" + session.user.id} and not success and at > now() - interval '15 minutes'`;
      if (n >= 5) {
        await tx`delete from sessions where id = ${session.id}`;
        throw new UserError("Too many wrong codes. Sign in again.");
      }

      const [u] = await tx`select totp_secret_enc, recovery_codes from users where id = ${session.user.id}`;
      let good = false;
      let usedRecovery = false;
      if (u?.totpSecretEnc && /^\d{6}$/.test(code.replace(/\s/g, ""))) {
        good = checkTotp(openTotpSecret(u.totpSecretEnc), code);
      } else if (code.length >= 10) {
        const h = sha256(code.toUpperCase());
        if ((u?.recoveryCodes ?? []).includes(h)) {
          good = true;
          usedRecovery = true;
          await tx`update users set recovery_codes = array_remove(recovery_codes, ${h}) where id = ${session.user.id}`;
        }
      }
      await tx`insert into login_attempts (email, ip, success) values (${"2fa:" + session.user.id}, ${ip}, ${good})`;
      await audit(tx, { ...SYSTEM, userId: session.user.id, label: session.user.name, ip },
        good ? (usedRecovery ? "auth.recovery_code_used" : "auth.2fa_ok") : "auth.2fa_failed", "user", session.user.id);
      return good;
    });

    if (!passed) return fail("That code is not right. Codes change every 30 seconds.");
    await rotateSession(session.user.id, true);
    redirect(next);
  });
}

export async function beginTotpSetup(): Promise<{ secret: string }> {
  const session = await requirePartialSession();
  if (session.user.totpEnabled) redirect("/");
  // A fresh secret each visit; it is only kept once a code proves it works.
  return { secret: newTotpSecret() };
}

export async function confirmTotpSetup(fd: FormData): Promise<ActionResult<{ codes: string[] }>> {
  return guard(async () => {
    notInDemo("Two-factor setup");
    const session = await requirePartialSession();
    const secret = String(fd.get("secret") ?? "");
    const code = String(fd.get("code") ?? "");
    if (!/^[A-Z2-7]{32}$/.test(secret)) return fail("Setup expired. Reload the page.");
    if (!checkTotp(secret, code)) return fail("That code does not match. Check the time on your phone and try again.");

    const { codes, hashes } = newRecoveryCodes();
    await asSystem(async (tx) => {
      await tx`
        update users set totp_secret_enc = ${sealTotpSecret(secret)}, totp_enabled = true, recovery_codes = ${hashes}
        where id = ${session.user.id}`;
      await audit(tx, { ...SYSTEM, userId: session.user.id, label: session.user.name, ip: await clientIp() },
        "auth.2fa_enabled", "user", session.user.id);
    });
    // Mark this session verified without touching the cookie: changing a
    // cookie inside an action re-renders the page, which would navigate away
    // before the recovery codes are shown. The token is rotated on Continue.
    await asSystem((tx) => tx`update sessions set mfa_passed = true where id = ${session.id}`);
    return ok("Two-factor sign-in is on.", { codes });
  });
}

export async function finishTotpSetup() {
  const session = await requirePartialSession();
  if (!session.user.totpEnabled) redirect("/setup/2fa");
  await rotateSession(session.user.id, true);
  redirect("/");
}

export async function signOut() {
  const s = await getSession();
  if (s) {
    await asSystem((tx) => audit(tx, { ...SYSTEM, userId: s.user.id, label: s.user.name }, "auth.sign_out", "user", s.user.id));
  }
  await destroySession();
  redirect("/login");
}

const changePasswordSchema = z.object({
  current: z.string().min(1, "Enter your current password"),
  next: z.string(),
});

export async function changePassword(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    notInDemo("Changing the password");
    const { session, ctx } = await requireUser();
    const input = changePasswordSchema.parse({ current: fd.get("current"), next: fd.get("next") });
    const problem = passwordProblem(input.next);
    if (problem) return fail(problem);
    return asSystem(async (tx) => {
      const [u] = await tx`select password_hash from users where id = ${session.user.id}`;
      if (!(await verifyPassword(u.passwordHash, input.current))) return fail("Your current password is not right.");
      await tx`update users set password_hash = ${await hashPassword(input.next)}, password_changed_at = now() where id = ${session.user.id}`;
      // Sign out every other device.
      await tx`delete from sessions where user_id = ${session.user.id} and id <> ${session.id}`;
      await audit(tx, ctx, "auth.password_changed", "user", session.user.id);
      return ok("Password changed. Other devices have been signed out.");
    });
  });
}

export async function signOutEverywhere(): Promise<ActionResult> {
  return guard(async () => {
    notInDemo("Signing out other devices");
    const { session, ctx } = await requireUser();
    await asSystem(async (tx) => {
      await tx`delete from sessions where user_id = ${session.user.id} and id <> ${session.id}`;
      await audit(tx, ctx, "auth.sessions_revoked", "user", session.user.id);
    });
    return ok("Signed out of all other devices.");
  });
}

/** First sign-in after an administrator created or reset the account. */
export async function setInitialPassword(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const session = await requirePartialSession();
    if (!session.mfaPassed) redirect("/login/verify");
    const next = String(fd.get("next") ?? "");
    const again = String(fd.get("again") ?? "");
    if (next !== again) return fail("The two passwords don't match.");
    const problem = passwordProblem(next);
    if (problem) return fail(problem);
    await asSystem(async (tx) => {
      await tx`update users set password_hash = ${await hashPassword(next)}, must_change_password = false, password_changed_at = now() where id = ${session.user.id}`;
      await tx`delete from sessions where user_id = ${session.user.id} and id <> ${session.id}`;
      await audit(tx, { ...SYSTEM, userId: session.user.id, label: session.user.name, ip: await clientIp() }, "auth.password_set", "user", session.user.id);
    });
    redirect("/");
  });
}
