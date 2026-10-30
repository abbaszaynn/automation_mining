import type { Zx } from "../zirconix";

/*
 * Everything here reads Zirconix's `ops` views. Figures are never stored on
 * this side, so they are always the same as Zirconix's own.
 */

export type ZxAccount = { id: string; name: string; kind: string; bankLabel: string | null; isActive: boolean; deposited: number; transferredOut: number; balance: number };
export type ZxProject = { projectId: string; code: string; name: string; status: string; opsProjectId: string | null; invested: number; committed: number; transferred: number; spent: number };
export type ZxInvestor = { id: string; name: string; email: string | null; phone: string | null; invested: number; committed: number };
export type ZxDeposit = {
  id: string; depositDate: string; amount: number; accountId: string; accountName: string; sourceType: string; sourceName: string | null;
  investorId: string | null; projectId: string | null; createdAt: string;
};
export type ZxSpending = { projectId: string; id: string; spentOn: string; category: string; payee: string | null; amount: number; receiptCount: number; spentBy: string; createdAt: string };
export type ZxCommitment = { investorId: string; projectId: string; committedAmount: number; agreementDate: string | null; sharePercent: number | null };

/** What is left, and where it sits. */
export function projectPosition(p: Pick<ZxProject, "invested" | "transferred" | "spent">) {
  return {
    left: p.invested - p.spent, // received but not yet spent
    inBank: p.invested - p.transferred, // not yet sent out
    withDirectors: p.transferred - p.spent, // sent out, receipts still to come
  };
}

export async function financeOverview(zx: Zx) {
  const [accounts, projects, investors, deposits, untagged, totals] = await Promise.all([
    zx<ZxAccount[]>`select * from ops.accounts order by is_active desc, name`,
    zx<ZxProject[]>`select * from ops.project_finance order by name`,
    zx<ZxInvestor[]>`
      select i.id, i.name, i.email, i.phone,
             coalesce((select sum(d.amount) from ops.deposits d where d.investor_id = i.id), 0) as invested,
             coalesce((select sum(c.committed_amount) from ops.commitments c where c.investor_id = i.id), 0) as committed
      from ops.investors i order by i.name`,
    zx<ZxDeposit[]>`select * from ops.deposits order by deposit_date desc, created_at desc limit 15`,
    zx<{ n: number; amount: number }[]>`
      select count(*)::int as n, coalesce(sum(amount), 0) as amount from ops.deposits
      where source_type = 'investor' and project_id is null`,
    zx<{ fromInvestors: number; fromDirectors: number }[]>`
      select coalesce(sum(amount) filter (where source_type = 'investor'), 0) as from_investors,
             coalesce(sum(amount) filter (where source_type = 'director'), 0) as from_directors
      from ops.deposits`,
  ]);
  return { accounts, projects, investors, deposits, untagged: untagged[0], totals: totals[0] };
}

/** Zirconix's balance for one account at the end of a day, to set against a bank statement. */
export async function balanceOn(zx: Zx, accountId: string, date: string) {
  const [r] = await zx<{ balance: number }[]>`
    select coalesce((select sum(amount) from ops.deposits where account_id = ${accountId} and deposit_date <= ${date}), 0)
         - coalesce((select sum(amount) from ops.transfers where account_id = ${accountId} and transfer_date <= ${date}), 0) as balance`;
  return r.balance;
}

/**
 * One project's money. With `only`, deposits and commitments are limited to
 * that investor: an investor sees the project's totals and spending, and
 * their own contributions, never another investor's. An investor account not
 * yet linked to a Zirconix investor (investorId null) sees none.
 */
export async function projectMoney(zx: Zx, projectId: string, only?: { investorId: string | null }) {
  const mine = () => (only ? (only.investorId ? zx`and investor_id = ${only.investorId}` : zx`and false`) : zx``);
  const [[finance], byCategory, spending, deposits, commitments] = await Promise.all([
    zx<ZxProject[]>`select * from ops.project_finance where project_id = ${projectId}`,
    zx<{ category: string; amount: number; n: number }[]>`
      select category, sum(amount) as amount, count(*)::int as n from ops.project_spending
      where project_id = ${projectId} group by category order by 2 desc`,
    zx<ZxSpending[]>`select * from ops.project_spending where project_id = ${projectId} order by spent_on desc, created_at desc limit 100`,
    zx<ZxDeposit[]>`select * from ops.deposits where project_id = ${projectId} ${mine()} order by deposit_date desc, created_at desc`,
    zx<ZxCommitment[]>`select * from ops.commitments where project_id = ${projectId} ${mine()}`,
  ]);
  if (!finance) return null;
  return { finance, byCategory, spending, deposits, commitments };
}

/** The Zirconix project a site project is linked to: set here, or named in Zirconix. */
export async function findZxProject(zx: Zx, opsProjectId: string, zirconixProjectId: string | null) {
  const [p] = zirconixProjectId
    ? await zx<{ projectId: string }[]>`select project_id from ops.project_finance where project_id = ${zirconixProjectId}`
    : await zx<{ projectId: string }[]>`select project_id from ops.project_finance where ops_project_id = ${opsProjectId}`;
  return p?.projectId ?? null;
}
