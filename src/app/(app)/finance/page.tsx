import { ExternalLink, FileText, Landmark, Plus } from "lucide-react";
import Link from "next/link";
import { MoneyBar, MoneyTiles, ZirconixNotice } from "@/components/money";
import { Dialog } from "@/components/ui/client";
import { Badge, Button, EmptyState, PageHeader, Panel, Table, Td, Th } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { PROJECT_STATUS, pkr } from "@/lib/projects";
import { cn, daysFromToday, formatDate } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { zirconixAppUrl } from "@/server/env";
import { financeOverview, projectPosition } from "@/server/queries/finance";
import { zirconix } from "@/server/zirconix";
import { StatementForm } from "./statement-form";

export const metadata = { title: "Finance" };

type Statement = {
  id: string; accountId: string; accountName: string; statementDate: Date; balance: number; systemBalance: number | null;
  note: string | null; fileName: string | null; recordedByName: string | null; createdAt: Date;
};

/** How a bank statement compares with Zirconix. */
function check(s: Statement | undefined) {
  if (!s) return { tone: "warn" as const, label: "No statement yet" };
  const diff = s.systemBalance === null ? null : Number(s.balance) - Number(s.systemBalance);
  if (diff !== null && Math.abs(diff) >= 1) return { tone: "danger" as const, label: `Bank ${diff > 0 ? "+" : "−"}${pkr(Math.abs(diff))}` };
  const age = -daysFromToday(s.statementDate);
  if (age > 35) return { tone: "warn" as const, label: `Matched, ${age} days ago` };
  return { tone: "ok" as const, label: diff === null ? "Not checked" : "Matches" };
}

export default async function FinancePage() {
  const { session, ctx } = await requireUser("finance.view");
  const manage = can(session.user.role, "finance.manage");
  const admin = can(session.user.role, "settings.manage");

  const [zx, local] = await Promise.all([
    zirconix(financeOverview),
    withCtx(ctx, async (tx) => ({
      statements: await tx<Statement[]>`
        select s.id, s.account_id, s.account_name, s.statement_date, s.balance::float as balance, s.system_balance::float as system_balance,
               s.note, s.file_name, u.name as recorded_by_name, s.created_at
        from bank_statements s left join users u on u.id = s.recorded_by
        order by s.statement_date desc, s.id desc limit 40`,
      projects: await tx<{ id: string; name: string; zirconixProjectId: string | null }[]>`select id, name, zirconix_project_id from projects`,
    })),
  ]);

  const latest = new Map<string, Statement>();
  for (const s of local.statements) if (!latest.has(s.accountId)) latest.set(s.accountId, s);
  const opsProject = (zxId: string, opsId: string | null) => local.projects.find((p) => p.zirconixProjectId === zxId) ?? local.projects.find((p) => p.id === opsId);

  const d = zx.ok ? zx.data : null;
  const active = d?.accounts.filter((a) => a.isActive) ?? [];
  const cash = active.reduce((a, x) => a + x.balance, 0);
  const sent = d?.accounts.reduce((a, x) => a + x.transferredOut, 0) ?? 0;
  const toCome = d?.investors.reduce((a, i) => a + Math.max(0, i.committed - i.invested), 0) ?? 0;
  const mismatched = active.filter((a) => check(latest.get(a.id)).tone === "danger").length;

  return (
    <>
      <PageHeader
        title="Finance"
        description="Live from Zirconix, the company's book of money. Deposits, transfers and receipts are entered and approved there; this page shows where every rupee is."
        actions={
          <>
            {manage && d && (
              <Dialog
                title="Enter a statement balance"
                description="From the bank statement, for checking against Zirconix."
                trigger={
                  <Button variant="primary">
                    <Plus /> Statement balance
                  </Button>
                }
              >
                <StatementForm accounts={active.map((a) => ({ id: a.id, name: a.name }))} />
              </Dialog>
            )}
            <a href={zirconixAppUrl} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:bg-surface-2">
              Open Zirconix <ExternalLink className="size-3.5" />
            </a>
          </>
        }
      />

      <ZirconixNotice state={zx} appUrl={zirconixAppUrl} admin={admin} />

      {!d ? (
        <EmptyState icon={<Landmark />} title="No figures to show" className="rounded-xl border border-line bg-surface">
          Bank balances, investor money and project accounts appear here once Zirconix is connected.
        </EmptyState>
      ) : (
        <>
          <MoneyTiles
            tiles={[
              { label: "Received from investors", value: pkr(d.totals.fromInvestors), sub: d.totals.fromDirectors ? `plus ${pkr(d.totals.fromDirectors)} from directors` : "all deposits tagged investor" },
              { label: "In bank & cash", value: pkr(cash), sub: `${active.length} account${active.length === 1 ? "" : "s"}, per Zirconix`, tone: cash < 0 ? "danger" : undefined },
              { label: "Sent to directors", value: pkr(sent), sub: "for site and office spending" },
              { label: "Still to come", value: pkr(toCome), sub: "committed by investors, not yet paid in", tone: toCome > 0 ? "warn" : undefined },
            ]}
          />

          {(mismatched > 0 || d.untagged.n > 0) && (
            <ul className="mt-4 flex flex-col gap-2">
              {mismatched > 0 && (
                <li className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-2.5 text-sm text-ink-2">
                  <strong className="text-danger">{mismatched} account{mismatched === 1 ? "" : "s"}</strong> {mismatched === 1 ? "doesn't" : "don't"} match the last bank statement.
                  Something is missing or wrong in Zirconix: find it, correct it there, then enter the next statement.
                </li>
              )}
              {d.untagged.n > 0 && (
                <li className="rounded-lg border border-warn/30 bg-warn-soft px-4 py-2.5 text-sm text-ink-2">
                  <strong className="text-warn">{d.untagged.n} investor deposit{d.untagged.n === 1 ? "" : "s"}</strong> ({pkr(d.untagged.amount)}) {d.untagged.n === 1 ? "isn't" : "aren't"} tagged to a project yet,
                  so no project or investor sees {d.untagged.n === 1 ? "it" : "them"}. Tag {d.untagged.n === 1 ? "it" : "them"} in Zirconix.
                </li>
              )}
            </ul>
          )}

          <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="flex min-w-0 flex-col gap-6">
              <Panel title="Bank accounts" description="Zirconix's balance, checked against the latest bank statement." bodyClassName="p-0">
                {d.accounts.length === 0 ? (
                  <p className="p-4 text-sm text-ink-3">No accounts in Zirconix yet.</p>
                ) : (
                  <Table>
                    <thead>
                      <tr>
                        <Th>Account</Th>
                        <Th className="text-right">Zirconix balance</Th>
                        <Th>Last statement</Th>
                        <Th>Check</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.accounts.map((a) => {
                        const s = latest.get(a.id);
                        const c = check(s);
                        return (
                          <tr key={a.id} className={cn(!a.isActive && "opacity-60")}>
                            <Td>
                              <span className="block font-medium text-ink">{a.name}</span>
                              <span className="block text-2xs capitalize text-ink-3">{[a.kind, a.bankLabel, !a.isActive && "closed"].filter(Boolean).join(" · ")}</span>
                            </Td>
                            <Td className={cn("tabular whitespace-nowrap text-right font-medium", a.balance < 0 ? "text-danger" : "text-ink")}>{pkr(a.balance)}</Td>
                            <Td className="whitespace-nowrap text-ink-2">
                              {s ? (
                                <>
                                  <span className="tabular block">{pkr(s.balance)}</span>
                                  <span className="block text-2xs text-ink-3">{formatDate(s.statementDate, true)}</span>
                                </>
                              ) : (
                                "—"
                              )}
                            </Td>
                            <Td>
                              <Badge tone={c.tone}>{c.label}</Badge>
                            </Td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </Table>
                )}
              </Panel>

              <Panel title="Projects" description="Money in from investors, sent to site, spent with receipts, and what is left.">
                {d.projects.length === 0 ? (
                  <p className="text-sm text-ink-3">No projects in Zirconix yet. Add one there (e.g. Project Hilal Abad) and tag its deposits and transfers.</p>
                ) : (
                  <ul className="flex flex-col divide-y divide-line">
                    {d.projects.map((p) => {
                      const pos = projectPosition(p);
                      const ops = opsProject(p.projectId, p.opsProjectId);
                      return (
                        <li key={p.projectId} className="py-4 first:pt-0 last:pb-0">
                          <div className="mb-3 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              {ops ? (
                                <Link href={`/projects/${ops.id}`} className="font-semibold text-ink hover:underline">
                                  {p.name}
                                </Link>
                              ) : (
                                <span className="font-semibold text-ink">{p.name}</span>
                              )}
                              <span className="block text-2xs text-ink-3">{ops ? "Linked to the site ledger" : "Not linked to a site project yet"}</span>
                            </div>
                            <Badge tone={p.status === "active" ? "ok" : p.status === "paused" ? "warn" : "neutral"}>{PROJECT_STATUS[p.status] ?? p.status}</Badge>
                          </div>
                          <dl className="mb-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                            {(
                              [
                                ["Committed", p.committed],
                                ["Received", p.invested],
                                ["Sent to site", p.transferred],
                                ["Spent", p.spent],
                                ["Left", pos.left],
                              ] as const
                            ).map(([k, v]) => (
                              <div key={k}>
                                <dt className="text-2xs text-ink-3">{k}</dt>
                                <dd className={cn("tabular font-medium", k === "Left" && v < 0 ? "text-danger" : "text-ink")}>{pkr(v)}</dd>
                              </div>
                            ))}
                          </dl>
                          <MoneyBar invested={p.invested} transferred={p.transferred} spent={p.spent} committed={p.committed} />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            </div>

            <aside className="flex min-w-0 flex-col gap-6">
              <Panel title="Investors" bodyClassName="p-0">
                {d.investors.length === 0 ? (
                  <p className="p-4 text-sm text-ink-3">No investors in Zirconix yet.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {d.investors.map((i) => {
                      const due = i.committed - i.invested;
                      return (
                        <li key={i.id} className="px-4 py-3">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate font-medium text-ink">{i.name}</span>
                            <span className="tabular text-sm font-medium text-ink">{pkr(i.invested)}</span>
                          </span>
                          <span className="flex justify-between gap-2 text-2xs text-ink-3">
                            <span>{i.committed ? `of ${pkr(i.committed)} committed` : "no commitment recorded"}</span>
                            {due > 0 && <span className="text-warn">{pkr(due)} to come</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>

              <Panel title="Recent deposits" bodyClassName="p-0">
                {d.deposits.length === 0 ? (
                  <p className="p-4 text-sm text-ink-3">No deposits yet.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {d.deposits.map((x) => {
                      const project = d.projects.find((p) => p.projectId === x.projectId);
                      return (
                        <li key={x.id} className="flex gap-3 px-4 py-2.5">
                          <span className="w-12 shrink-0 pt-0.5 text-xs text-ink-3">{formatDate(x.depositDate)}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-ink">{x.sourceName ?? (x.sourceType === "investor" ? "Investor" : "Director")}</span>
                            <span className="block truncate text-2xs text-ink-3">
                              {project ? project.name : x.sourceType === "investor" ? <span className="text-warn">No project tag</span> : "General"} · {x.accountName}
                            </span>
                          </span>
                          <span className="tabular shrink-0 text-sm font-medium text-ok">+{pkr(x.amount)}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            </aside>
          </div>
        </>
      )}

      {local.statements.length > 0 && (
        <Panel title="Statement history" description="Every balance entered, with Zirconix's figure for the same day. Entries are never edited." className="mt-6" bodyClassName="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Account</Th>
                <Th className="text-right">Bank</Th>
                <Th className="text-right">Zirconix</Th>
                <Th className="text-right">Difference</Th>
                <Th>Entered by</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {local.statements.map((s) => {
                const diff = s.systemBalance === null ? null : s.balance - s.systemBalance;
                return (
                  <tr key={s.id}>
                    <Td className="whitespace-nowrap">{formatDate(s.statementDate, true)}</Td>
                    <Td>
                      {s.accountName}
                      {s.note && <span className="block text-2xs text-ink-3">{s.note}</span>}
                    </Td>
                    <Td className="tabular whitespace-nowrap text-right">{pkr(s.balance)}</Td>
                    <Td className="tabular whitespace-nowrap text-right text-ink-2">{s.systemBalance === null ? "—" : pkr(s.systemBalance)}</Td>
                    <Td className={cn("tabular whitespace-nowrap text-right font-medium", diff === null ? "text-ink-3" : Math.abs(diff) < 1 ? "text-ok" : "text-danger")}>
                      {diff === null ? "—" : Math.abs(diff) < 1 ? "0" : `${diff > 0 ? "+" : "−"}${pkr(Math.abs(diff))}`}
                    </Td>
                    <Td className="whitespace-nowrap text-ink-2">{s.recordedByName ?? "—"}</Td>
                    <Td>
                      {s.fileName && (
                        <a href={`/finance/statements/${s.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-ink-2 hover:text-ink" title={s.fileName}>
                          <FileText className="size-3.5" /> Statement
                        </a>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Panel>
      )}
    </>
  );
}
