import { Briefcase } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StageBar } from "@/components/licence-track";
import { MoneyBar, ZirconixNotice } from "@/components/money";
import { Badge, EmptyState, PageHeader } from "@/components/ui/primitives";
import { LICENCE_STAGES, stageIndex } from "@/lib/licensing";
import { PROJECT_STATUS, pkr } from "@/lib/projects";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { zirconixAppUrl } from "@/server/env";
import { findZxProject, projectMoney } from "@/server/queries/finance";
import { zirconix } from "@/server/zirconix";

export const metadata = { title: "My investment" };

/**
 * An investor's home. Row-level security limits the projects query to the
 * projects they were given; Zirconix figures are limited to their own money.
 */
export default async function PortalPage() {
  const { session, ctx } = await requireUser("portal.view");
  const { me, projects } = await withCtx(ctx, async (tx) => ({
    me: (await tx<{ zirconixInvestorId: string | null }[]>`select zirconix_investor_id from users where id = ${ctx.userId}`)[0],
    projects: await tx<{ id: string; name: string; status: string; zirconixProjectId: string | null; leaseName: string | null; stage: string | null }[]>`
      select p.id, p.name, p.status, p.zirconix_project_id, l.name as lease_name, l.stage
      from projects p left join leases l on l.id = p.lease_id order by p.name`,
  }));
  if (projects.length === 1) redirect(`/portal/${projects[0].id}`);

  const money = await zirconix(async (zx) => {
    const out = new Map<string, Awaited<ReturnType<typeof projectMoney>>>();
    for (const p of projects) {
      const zxId = await findZxProject(zx, p.id, p.zirconixProjectId);
      if (zxId) out.set(p.id, await projectMoney(zx, zxId, { investorId: me?.zirconixInvestorId ?? null }));
    }
    return out;
  });

  return (
    <>
      <PageHeader title={`Welcome, ${session.user.name.split(" ")[0]}`} description="Your investment with Durr & Zircon: what you put in, how it is being spent, and how the work is going." />
      <ZirconixNotice state={money} appUrl={zirconixAppUrl} />
      {projects.length === 0 ? (
        <EmptyState icon={<Briefcase />} title="No projects shared with you yet" className="rounded-xl border border-line bg-surface">
          The company will add the projects you invest in. If you expected to see one, contact Durr &amp; Zircon.
        </EmptyState>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {projects.map((p) => {
            const m = money.ok ? money.data.get(p.id) : null;
            const paidIn = m?.deposits.reduce((a, d) => a + d.amount, 0) ?? 0;
            const at = stageIndex(p.stage);
            return (
              <li key={p.id}>
                <Link href={`/portal/${p.id}`} className="block rounded-xl border border-line bg-surface p-5 transition-colors hover:border-line-strong hover:bg-sunk">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block text-lg font-semibold text-ink">{p.name}</span>
                      {p.leaseName && <span className="block text-sm text-ink-3">{p.leaseName}</span>}
                    </span>
                    <Badge tone={p.status === "active" ? "ok" : "neutral"}>{PROJECT_STATUS[p.status]}</Badge>
                  </span>
                  {m && (
                    <>
                      <span className="mt-4 grid grid-cols-3 gap-3 text-sm">
                        <span><span className="block text-xs text-ink-3">You paid in</span><span className="tabular font-medium text-ink">{pkr(paidIn)}</span></span>
                        <span><span className="block text-xs text-ink-3">Project spent</span><span className="tabular font-medium text-ink">{pkr(m.finance.spent)}</span></span>
                        <span><span className="block text-xs text-ink-3">Project left</span><span className="tabular font-medium text-ink">{pkr(m.finance.invested - m.finance.spent)}</span></span>
                      </span>
                      <span className="mt-3 block">
                        <MoneyBar invested={m.finance.invested} transferred={m.finance.transferred} spent={m.finance.spent} />
                      </span>
                    </>
                  )}
                  {p.stage && (
                    <span className="mt-4 block">
                      <StageBar stage={p.stage} />
                      <span className="mt-1 block text-2xs text-ink-3">Licence: {at >= 0 ? LICENCE_STAGES[at].label : "—"}</span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
