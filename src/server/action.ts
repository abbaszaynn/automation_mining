import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { fail, type ActionResult } from "@/lib/action";
import { env } from "./env";

export class UserError extends Error {}

/**
 * In the public demo everyone shares the same accounts, so anything that
 * would lock other visitors out or change who can sign in is switched off.
 */
export function notInDemo(what: string) {
  if (env.demoMode) throw new UserError(`${what} is switched off in the public demo.`);
}

/**
 * Wraps a server action so expected failures come back as a readable message
 * and unexpected ones are logged without leaking internals to the browser.
 * Next's redirect/notFound signals pass straight through.
 */
export async function guard<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof UserError) return fail(err.message);
    if (err instanceof ZodError) {
      const first = err.issues[0];
      const field = first?.path.join(".");
      return fail(field ? `${humanise(field)}: ${first.message}` : (first?.message ?? "Check the form and try again."));
    }
    const pg = err as { code?: string; constraint_name?: string };
    if (pg.code === "23505") return fail("That already exists. Use a different value.");
    if (pg.code === "42501") return fail("You do not have access to that record.");
    console.error("[action]", err);
    return fail("Something went wrong on our side. Try again, and tell the administrator if it keeps happening.");
  }
}

function humanise(field: string) {
  const s = field.replace(/([A-Z])/g, " $1").replace(/[_.]/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

/** FormData → plain object, trimming strings and turning "" into undefined. */
export function formObject(fd: FormData): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of fd.entries()) {
    if (typeof v !== "string" || k.startsWith("$ACTION")) continue;
    const t = v.trim();
    out[k] = t === "" ? undefined : t;
  }
  return out;
}
