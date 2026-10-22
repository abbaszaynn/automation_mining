import { withCtx, type Ctx } from "../db";

export async function loadDashboard(ctx: Ctx) {
  return withCtx(ctx, async (tx) => {
    const open = await tx`
      select t.id, t.ref, t.title, t.kind, t.priority, t.due_at, t.status, t.escalation_level,
             u.name as owner_name, c.name as company_name, a.short_name as authority
      from tasks t
      left join users u on u.id = t.owner_id
      left join companies c on c.id = t.company_id
      left join correspondence k on k.id = t.correspondence_id
      left join authorities a on a.id = k.authority_id
      where t.status in ('open','in_progress') and t.due_at < now() + interval '30 days'
      order by t.due_at`;

    const byCompany = await tx`
      select c.id, c.name,
        count(t.id) filter (where t.status in ('open','in_progress'))::int as open,
        count(t.id) filter (where t.status in ('open','in_progress') and t.due_at < now())::int as overdue,
        count(t.id) filter (where t.status in ('open','in_progress') and t.due_at between now() and now() + interval '7 days')::int as week,
        count(t.id) filter (where t.status = 'done' and t.completed_at > now() - interval '30 days')::int as done30,
        count(t.id) filter (where t.status = 'done' and t.completed_at > now() - interval '30 days' and t.completed_at <= t.due_at)::int as ontime30,
        (select count(*)::int from leases l where l.company_id = c.id and l.expires_on < now() + interval '180 days' and l.status <> 'relinquished') as renewals
      from companies c
      left join tasks t on t.company_id = c.id
      group by c.id, c.name, c.kind
      having count(t.id) > 0 or exists (select 1 from leases l where l.company_id = c.id)
      order by c.kind = 'parent' desc, c.name`;

    const pipeline = await tx`
      select stage, count(*)::int as n, coalesce(sum(est_value_usd), 0)::float as value
      from leads where duplicate_of is null group by stage`;

    const hotLeads = await tx`
      select id, ref, name, entity, country, score, stage, created_at, kind
      from leads where duplicate_of is null and stage not in ('won','lost')
      order by (stage = 'new') desc, score desc, created_at desc limit 5`;

    const [leadStats] = await tx`
      select count(*) filter (where created_at > now() - interval '7 days')::int as week,
             count(*) filter (where stage = 'new' and created_at < now() - interval '48 hours')::int as stale
      from leads where duplicate_of is null`;

    const renewals = await tx`
      select l.id, l.name, l.lease_no, l.expires_on, l.status, c.name as company_name
      from leases l join companies c on c.id = l.company_id
      where l.expires_on is not null and l.expires_on < now() + interval '180 days' and l.status <> 'relinquished'
      order by l.expires_on limit 6`;

    const mines = await tx`
      select l.id, l.name, l.stage, l.next_step, l.next_step_due, c.name as company_name
      from leases l join companies c on c.id = l.company_id
      where l.status <> 'relinquished'
      order by l.next_step_due nulls last, c.name, l.name`;

    const [leaseStats] = await tx`
      select count(*)::int as total,
             count(*) filter (where status in ('active','renewal_due'))::int as active,
             coalesce(sum(area_hectares), 0)::float as hectares
      from leases`;

    const approvals = await tx`
      select a.id, a.title, a.detail, a.kind, a.amount, a.currency, a.created_at, u.name as requested_by
      from approvals a left join users u on u.id = a.requested_by
      where a.status = 'pending' order by a.created_at limit 5`;

    const completed = await tx`
      select t.id, t.ref, t.title, t.completed_at, t.due_at, u.name as by_name
      from tasks t left join users u on u.id = t.completed_by
      where t.status = 'done' order by t.completed_at desc limit 5`;

    const [letters] = await tx`
      select count(*) filter (where status = 'triage')::int as triage,
             count(*) filter (where received_at > now() - interval '7 days')::int as week
      from correspondence`;

    return { open, byCompany, pipeline, hotLeads, leadStats, renewals, mines, leaseStats, approvals, completed, letters };
  });
}
