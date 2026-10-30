"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireUser, SCOPE_COOKIE } from "../auth/session";
import { withCtx } from "../db";

export async function setScope(companyId: string) {
  const { session } = await requireUser();
  const u = session.user;
  const valid = companyId === "all" || u.allCompanies || u.companyIds.includes(companyId);
  if (!valid || !/^(all|[0-9a-f-]{36})$/.test(companyId)) return;
  (await cookies()).set(SCOPE_COOKIE, companyId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 90 });
  revalidatePath("/", "layout");
}

export async function markAllRead() {
  const { session, ctx } = await requireUser();
  await withCtx(ctx, (tx) => tx`update notifications set read_at = now() where user_id = ${session.user.id} and read_at is null`);
  revalidatePath("/", "layout");
}

export type SearchHit = { type: string; title: string; sub: string; href: string };

/** ⌘K search across the records this user may see (RLS applies). */
export async function globalSearch(q: string): Promise<SearchHit[]> {
  const { ctx } = await requireUser();
  const term = q.trim().slice(0, 80);
  if (term.length < 2 || ctx.role === "investor") return [];
  const like = `%${term.replace(/[%_\\]/g, (m) => "\\" + m)}%`;
  return withCtx(ctx, async (tx) => {
    const rows = await tx`
      (select 'Task' as type, ref || ' · ' || title as title, status as sub, '/deadlines/' || id as href
         from tasks where title ilike ${like} or ref ilike ${like} limit 6)
      union all
      (select 'Letter', ref || ' · ' || subject, coalesce(their_ref, ''), '/correspondence/' || id
         from correspondence where subject ilike ${like} or ref ilike ${like} or their_ref ilike ${like} limit 6)
      union all
      (select 'Lead', name || coalesce(' · ' || entity, ''), stage || coalesce(' · ' || country, ''), '/leads/' || id
         from leads where name ilike ${like} or entity ilike ${like} or email ilike ${like} limit 6)
      union all
      (select 'Lease', lease_no || ' · ' || name, coalesce(district, ''), '/leases/' || id
         from leases where name ilike ${like} or lease_no ilike ${like} or district ilike ${like} limit 6)
      union all
      (select 'Document', title, category, '/vault/' || id
         from documents where deleted_at is null and (title ilike ${like} or search @@ plainto_tsquery('simple', ${term})) limit 6)`;
    return rows as unknown as SearchHit[];
  });
}
