import { CheckCircle2, Clock } from "lucide-react";
import { notFound } from "next/navigation";
import { StageSteps } from "@/components/licence-track";
import { CategoryBars, MoneyBar, MoneyTiles, ZirconixNotice } from "@/components/money";
import { Badge, PageHeader, Panel } from "@/components/ui/primitives";
import { formatWeight, PROJECT_STATUS, pkr } from "@/lib/projects";
import { formatDate } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { zirconixAppUrl } from "@/server/env";
import { findZxProject, projectMoney, projectPosition } from "@/server/queries/finance";
import { EMPTY_TOTALS, projectTotals } from "@/server/queries/projects";
import { zirconix } from "@/server/zirconix";

export const metadata = { title: "My investment" };

export default async function PortalProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { ctx } = await requireUser("portal.view");

  // Row-level security: an investor only finds the projects they were given.
  const local = await withCtx(ctx, async (tx) => {
    const [p] = await tx`
      select p.id, p.name, p.status, p.started_on, p.description, p.zirconix_project_id,
             l.name as lease_name, l.district, l.stage, l.next_step, l.next_step_due
      from projects p left join leases l on l.id = p.lease_id where p.id = ${id}`;
    if (!p) return null;
    const [me] = await tx<{ zirconixInvestorId: string | null }[]>`select zirconix_investor_id from users where id = ${ctx.userId}`;
    const totals = (await projectTotals(tx, [id])).get(id) ?? EMPTY_TOTALS;
    const notes = await tx<{ entryDate: Date; description: string }[]>`
      select entry_date, description from project_entries
      where project_id = ${id} and category = 'note' and voided_at is null order by entry_date desc, id desc limit 6`;
    return { p, me, totals, notes };
  });
  if (!local) notFound();
  const { p, me, totals: t } = local;

  const money = await zirconix(async (zx) => {
    const zxId = await findZxProject(zx, p.id, p.zirconixProjectId);
    return zxId ? projectMoney(zx, zxId, { investorId: me?.zirconixInvestorId ?? null }) : null;
  });
  const m = money.ok ? money.data : null;
  const pos = m ? projectPosition(m.finance) : null;
  const paidIn = m?.deposits.reduce((a, d) => a + d.amount, 0) ?? 0;
  const committed = m?.commitments.reduce((a, c) => a + c.committedAmount, 0) ?? 0;
  const share = m?.commitments.find((c) => c.sharePercent)?.sharePercent ?? null;

  return (
    <>
      <PageHeader
        back={{ href: "/portal", label: "My investment" }}
        title={p.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={p.status === "active" ? "ok" : "neutral"}>{PROJECT_STATUS[p.status]}</Badge>
            <span>{[p.leaseName, p.district, p.startedOn && `Started ${formatDate(p.startedOn, true)}`].filter(Boolean).join(" · ")}</span>
          </span>
        }
      />
      <ZirconixNotice state={money} appUrl={zirconixAppUrl} />

      {m && pos && (
        <>
          <h2 className="mb-2 text-sm font-semibold text-ink-2">Your investment</h2>
          {me?.zirconixInvestorId ? (
            <MoneyTiles
              tiles={[
                { label: "You committed", value: committed ? pkr(committed) : "—", sub: share ? `${share}% share` : "per your agreement" },
                { label: "You paid in", value: pkr(paidIn), sub: `${m.deposits.length} payment${m.deposits.length === 1 ? "" : "s"} received`, tone: "ok" },
                { label: "Still to pay", value: pkr(Math.max(0, committed - paidIn)), sub: committed ? "committed − paid in" : "no commitment recorded", tone: committed - paidIn > 0 ? "warn" : undefined },
                { label: "Your part of the project", value: m.finance.invested ? `${Math.round((paidIn / m.finance.invested) * 100)}%` : "—", sub: "of all money received for it" },
              ]}
            />
          ) : (
            <p className="rounded-lg border border-line bg-sunk px-4 py-3 text-sm text-ink-2">Your payments will appear here once the finance team links your account to your investor record.</p>
          )}

          <h2 className="mb-2 mt-6 text-sm font-semibold text-ink-2">Where the project&apos;s money is</h2>
          <section className="rounded-xl border border-line bg-surface p-4">
            <dl className="mb-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {(
                [
                  ["Received for the project", m.finance.invested, "from all investors"],
                  ["Sent to site", m.finance.transferred, "to the directors running it"],
                  ["Spent", m.finance.spent, "approved, receipts listed below"],
                  ["Left", pos.left, "received − spent"],
                ] as const
              ).map(([k, v, sub]) => (
                <div key={k}>
                  <dt className="text-2xs text-ink-3">{k}</dt>
                  <dd className="tabular text-lg font-semibold text-ink">{pkr(v)}</dd>
                  <dd className="text-2xs text-ink-3">{sub}</dd>
                </div>
              ))}
            </dl>
            <MoneyBar invested={m.finance.invested} transferred={m.finance.transferred} spent={m.finance.spent} />
          </section>
        </>
      )}
      {money.ok && !m && <p className="rounded-lg border border-line bg-sunk px-4 py-3 text-sm text-ink-2">The money for this project will appear here once its accounts are opened.</p>}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-6">
          {m && (
            <Panel title="Spending" description="Each payment made from the project's money, as approved in the company's finance system." bodyClassName="p-0">
              {m.spending.length === 0 ? (
                <p className="p-4 text-sm text-ink-3">Nothing spent yet.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {m.spending.map((s) => (
                    <li key={s.id} className="flex gap-3 px-4 py-3">
                      <span className="w-14 shrink-0 pt-0.5 text-xs text-ink-3">{formatDate(s.spentOn)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium capitalize text-ink">{s.category.replaceAll("_", " ")}</span>
                        <span className="block text-xs text-ink-3">{[s.payee, `by ${s.spentBy}`].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="tabular block text-sm font-medium text-ink">{pkr(s.amount)}</span>
                        {s.receiptCount > 0 ? (
                          <span className="inline-flex items-center gap-1 text-2xs text-ok"><CheckCircle2 className="size-3" /> {s.receiptCount > 1 ? `${s.receiptCount} receipts` : "Receipt"}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-2xs text-warn"><Clock className="size-3" /> Receipt pending</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          {m && me?.zirconixInvestorId && (
            <Panel title="Your payments" bodyClassName="p-0">
              {m.deposits.length === 0 ? (
                <p className="p-4 text-sm text-ink-3">No payments received yet.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {m.deposits.map((d) => (
                    <li key={d.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <span className="w-24 shrink-0 text-ink-2">{formatDate(d.depositDate, true)}</span>
                      <span className="min-w-0 flex-1 truncate text-ink-3">Received into {d.accountName}</span>
                      <span className="tabular font-medium text-ok">{pkr(d.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>

        <aside className="flex flex-col gap-6">
          {m && (
            <Panel title="Spending by kind">
              <CategoryBars rows={m.byCategory} />
            </Panel>
          )}

          <Panel title="Site">
            <dl className="grid grid-cols-3 gap-3 text-sm">
              {(
                [
                  ["Extracted", formatWeight(t.extractedKg)],
                  ["Dispatched", formatWeight(t.dispatchedKg)],
                  ["On site", formatWeight(t.extractedKg - t.dispatchedKg)],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-2xs text-ink-3">{k}</dt>
                  <dd className="tabular font-medium text-ink">{v}</dd>
                </div>
              ))}
            </dl>
            {local.notes.length > 0 && (
              <ul className="mt-4 flex flex-col gap-2 border-t border-line pt-3">
                {local.notes.map((n, i) => (
                  <li key={i} className="text-sm">
                    <span className="block text-2xs text-ink-3">{formatDate(n.entryDate)}</span>
                    <span className="whitespace-pre-line text-ink-2">{n.description.replace(/^Sample entry — /, "")}</span>
                  </li>
                ))}
              </ul>
            )}
            {t.lastEntry && <p className="mt-3 text-2xs text-ink-3">Site last updated {formatDate(t.lastEntry)}</p>}
          </Panel>

          {p.stage && (
            <Panel title="Licence progress">
              <StageSteps stage={p.stage} nextStep={p.nextStep} nextStepDue={p.nextStepDue} />
            </Panel>
          )}

          {p.description && (
            <Panel title="About">
              <p className="whitespace-pre-line text-sm text-ink-2">{p.description}</p>
            </Panel>
          )}
        </aside>
      </div>
    </>
  );
}
