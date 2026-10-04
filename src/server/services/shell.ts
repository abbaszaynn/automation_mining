import { withCtx, type Ctx } from "../db";

export type ShellData = {
  companies: { id: string; name: string }[];
  counts: { myOpen: number; overdue: number; approvals: number; newLeads: number; triage: number };
  unread: number;
  recent: { id: string; title: string; body: string; link: string | null; createdAt: string; readAt: string | null }[];
};

/** Everything the sidebar and top bar need, in one round trip. */
export async function loadShell(ctx: Ctx, userId: string): Promise<ShellData> {
  return withCtx(ctx, async (tx) => {
    const companies = await tx<{ id: string; name: string }[]>`
      select id, name from companies
      where ${ctx.allCompanies} or id = any(${ctx.companyIds}::uuid[])
         or exists (select 1 from users u where u.id = ${userId} and u.all_companies)
      order by kind = 'parent' desc, name`;
    const [c] = await tx`
      select
        (select count(*)::int from tasks where owner_id = ${userId} and status in ('open','in_progress')) as my_open,
        (select count(*)::int from tasks where status in ('open','in_progress') and due_at < now()) as overdue,
        (select count(*)::int from approvals where status = 'pending') as approvals,
        (select count(*)::int from leads where stage = 'new' and duplicate_of is null) as new_leads,
        (select count(*)::int from correspondence where status = 'triage') as triage,
        (select count(*)::int from notifications where user_id = ${userId} and channel = 'in_app' and read_at is null) as unread`;
    const recent = await tx`
      select id, title, body, link, created_at, read_at from notifications
      where user_id = ${userId} and channel = 'in_app'
      order by created_at desc limit 12`;
    return {
      companies,
      counts: { myOpen: c.myOpen, overdue: c.overdue, approvals: c.approvals, newLeads: c.newLeads, triage: c.triage },
      unread: c.unread,
      recent: recent.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), readAt: r.readAt?.toISOString() ?? null })) as ShellData["recent"],
    };
  });
}
