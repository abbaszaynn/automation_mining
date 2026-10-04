import { randomToken, sha256 } from "../auth/crypto";
import { asSystem } from "../db";

export type Scope = "leads:write" | "content:read";

export function newApiKey() {
  const prefix = randomToken(6).replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).padEnd(8, "x");
  const key = `dzk_${prefix}_${randomToken(32)}`;
  return { key, prefix, hash: sha256(key) };
}

/** Bearer key from a server-to-server request, checked against its scopes. */
export async function checkApiKey(req: Request, scope: Scope): Promise<{ id: string; name: string } | null> {
  const header = req.headers.get("authorization") ?? "";
  const key = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!/^dzk_[A-Za-z0-9]{8}_[A-Za-z0-9_-]{30,}$/.test(key)) return null;
  return asSystem(async (tx) => {
    const [row] = await tx`
      update api_keys set last_used_at = now()
      where key_hash = ${sha256(key)} and revoked_at is null and ${scope} = any(scopes)
      returning id, name`;
    return (row as { id: string; name: string }) ?? null;
  });
}

/**
 * Fixed-window limiter, per process. The platform runs as a single web
 * instance; behind several instances move this to Postgres or Redis.
 */
const windows = new Map<string, { count: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const w = windows.get(key);
  if (!w || w.reset < now) {
    windows.set(key, { count: 1, reset: now + windowMs });
    if (windows.size > 10_000) for (const [k, v] of windows) if (v.reset < now) windows.delete(k);
    return true;
  }
  w.count++;
  return w.count <= max;
}
