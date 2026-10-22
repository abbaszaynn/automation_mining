import type { Tx } from "../db";

/*
 * Every project figure is computed from its entries (voided ones excluded),
 * so the totals can always be traced back to the dated lines behind them.
 */

const COSTS = ["labour", "machinery", "fuel", "transport", "food", "other_cost"];
const KG = (alias = "") => `(case when ${alias}unit = 'ton' then ${alias}quantity * 1000 else ${alias}quantity end)`;

export async function projectTotals(tx: Tx, projectIds: string[]) {
  if (!projectIds.length) return new Map<string, Totals>();
  const rows = await tx.unsafe(
    `select project_id,
            coalesce(sum(amount) filter (where category = any($2)), 0)::float as spent,
            coalesce(sum(amount) filter (where category = 'payment_out'), 0)::float as paid,
            coalesce(sum(amount) filter (where category = 'payment_in'), 0)::float as received,
            coalesce(sum(${KG()}) filter (where category = 'extraction'), 0)::float as extracted_kg,
            coalesce(sum(${KG()}) filter (where category = 'dispatch'), 0)::float as dispatched_kg,
            coalesce(sum(quantity) filter (where category = 'labour'), 0)::float as worker_days,
            max(entry_date) as last_entry
     from project_entries where project_id = any($1) and voided_at is null
     group by project_id`,
    [projectIds, COSTS]
  );
  return new Map(rows.map((r) => [r.projectId as string, r as unknown as Totals]));
}

export type Totals = {
  spent: number;
  paid: number;
  received: number;
  extractedKg: number;
  dispatchedKg: number;
  workerDays: number;
  lastEntry: string | null;
};

export const EMPTY_TOTALS: Totals = { spent: 0, paid: 0, received: 0, extractedKg: 0, dispatchedKg: 0, workerDays: 0, lastEntry: null };

export async function loadProject(tx: Tx, id: string, category?: string) {
  const [project] = await tx`
    select p.*, c.name as company_name, l.name as lease_name, u.name as director_name
    from projects p join companies c on c.id = p.company_id
    left join leases l on l.id = p.lease_id left join users u on u.id = p.director_id
    where p.id = ${id}`;
  if (!project) return null;

  const [totals, byCategory, minerals, entries, labourToday] = await Promise.all([
    projectTotals(tx, [id]).then((m) => m.get(id) ?? EMPTY_TOTALS),
    tx`select category, coalesce(sum(amount), 0)::float as amount, count(*)::int as n
       from project_entries where project_id = ${id} and voided_at is null and category = any(${COSTS})
       group by category order by 2 desc`,
    tx.unsafe(
      `select coalesce(mineral, '—') as mineral,
              coalesce(sum(${KG()}) filter (where category = 'extraction'), 0)::float as extracted_kg,
              coalesce(sum(${KG()}) filter (where category = 'dispatch'), 0)::float as dispatched_kg,
              coalesce(sum(amount) filter (where category = 'dispatch'), 0)::float as sale_value
       from project_entries where project_id = $1 and voided_at is null and category in ('extraction','dispatch')
       group by 1 order by 2 desc`,
      [id]
    ),
    tx`select e.*, u.name as created_by_name from project_entries e left join users u on u.id = e.created_by
       where e.project_id = ${id} ${category ? tx`and e.category = ${category}` : tx``}
       order by e.entry_date desc, e.id desc limit 300`,
    tx`select entry_date, coalesce(sum(quantity), 0)::float as workers, coalesce(sum(amount), 0)::float as wages
       from project_entries where project_id = ${id} and voided_at is null and category = 'labour'
       group by entry_date order by entry_date desc limit 1`,
  ]);
  return { project, totals, byCategory, minerals, entries, labourToday: labourToday[0] ?? null };
}
