import Link from "next/link";
import { notFound } from "next/navigation";
import { MoneyBar, ZirconixNotice } from "@/components/money";
import { Dialog } from "@/components/ui/client";
import { Badge, Button, EmptyState, PageHeader, Panel } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { ENTRY_TYPES, formatWeight, PROJECT_STATUS, pkr } from "@/lib/projects";
import { cn, formatDate } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { zirconixAppUrl } from "@/server/env";
import { findZxProject, projectMoney, projectPosition } from "@/server/queries/finance";
import { loadProject } from "@/server/queries/projects";
import { zirconix } from "@/server/zirconix";
import { ProjectForm } from "../project-form";
import { EntryForm } from "./entry-form";
import { VoidButton } from "./void-button";

export const metadata = { title: "Project" };

const FILTERS: [string, string][] = [
  ["", "All"],
  ["labour", "Labour"],
  ["machinery", "Machinery"],
  ["fuel", "Fuel"],
  ["transport", "Transport"],
  ["food", "Food"],
  ["other_cost", "Other"],
  ["extraction", "Extracted"],
  ["dispatch", "Dispatched"],
  ["payment_out", "Paid"],
  ["payment_in", "Received"],
  ["note", "Notes"],
];

const qty = (n: number | string | null) => (n === null ? "" : Number(n).toLocaleString("en-PK", { maximumFractionDigits: 3 }));

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ c?: string }> }) {
  const { id } = await params;
  const { c } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const filter = c && ENTRY_TYPES[c] ? c : undefined;
  const { session, ctx } = await requireUser("projects.view");
  const manage = can(session.user.role, "projects.manage");

  const data = await withCtx(ctx, async (tx) => {
    const d = await loadProject(tx, id, filter);
    if (!d) return null;
    const editing = manage
      ? {
          companies: await tx<{ id: string; name: string }[]>`select id, name from companies order by name`,
          leases: await tx<{ id: string; name: string }[]>`select id, name from leases order by name`,
          users: await tx<{ id: string; name: string }[]>`select id, name from users where status = 'active' order by name`,
        }
      : null;
    return { ...d, editing };
  });
  if (!data) notFound();
  const { project: p, totals: t } = data;

  // The official money, from Zirconix; the ledger below is what the site reports.
  const money = await zirconix(async (zx) => {
    const zxId = await findZxProject(zx, p.id, p.zirconixProjectId);
    return {
      project: zxId ? await projectMoney(zx, zxId) : null,
      choices: data.editing ? await zx<{ projectId: string; name: string }[]>`select project_id, name from ops.project_finance order by name` : [],
    };
  });
  const zxp = money.ok ? money.data.project?.finance : undefined;
  const pos = zxp ? projectPosition(zxp) : null;
  const owed = t.spent - t.paid;
  const onSite = t.extractedKg - t.dispatchedKg;
  const maxCost = Math.max(1, ...data.byCategory.map((x) => x.amount));

  const tiles: [string, string, string?, string?][] = [
    ["Site costs", pkr(t.spent), p.budget ? `site-reported · of ${pkr(Number(p.budget))} budget` : "site-reported, all costs"],
    ["Paid out", pkr(t.paid), "wages and suppliers"],
    ["Still owed", pkr(Math.max(0, owed)), "spent − paid", owed > 0 ? "warn" : undefined],
    ["Received", pkr(t.received), "for material sold", t.received > 0 ? "ok" : undefined],
    ["Extracted", formatWeight(t.extractedKg), "all minerals"],
    ["Dispatched", formatWeight(t.dispatchedKg), "left the site"],
    ["On site", formatWeight(onSite), "extracted − dispatched"],
    ["Workers", data.labourToday ? `${qty(data.labourToday.workers)}` : "—", data.labourToday ? `on ${formatDate(data.labourToday.entryDate)} · ${qty(t.workerDays)} worker-days total` : "no labour recorded"],
  ];

  return (
    <>
      <PageHeader
        back={{ href: "/projects", label: "Projects" }}
        title={p.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={p.status === "active" ? "ok" : p.status === "paused" ? "warn" : "neutral"}>{PROJECT_STATUS[p.status]}</Badge>
            <span>
              {[p.leaseName ?? p.companyName, p.directorName && `Director: ${p.directorName}`, p.startedOn && `Started ${formatDate(p.startedOn, true)}`].filter(Boolean).join(" · ")}
            </span>
          </span>
        }
        actions={
          data.editing && (
            <Dialog title={`Edit ${p.name}`} wide trigger={<Button>Edit project</Button>}>
              <ProjectForm project={p as never} {...data.editing} zirconixProjects={money.ok ? money.data.choices : null} />
            </Dialog>
          )
        }
      />

      {money.ok && !zxp ? (
        manage && (
          <p className="mb-4 rounded-lg border border-line bg-sunk px-4 py-2.5 text-sm text-ink-2">
            Not linked to Zirconix yet, so investor money for this project isn&apos;t shown. Choose its Zirconix project under <strong>Edit project</strong>.
          </p>
        )
      ) : !money.ok ? (
        <ZirconixNotice state={money} appUrl={zirconixAppUrl} admin={can(session.user.role, "settings.manage")} className="mb-4" />
      ) : null}
      {zxp && pos && (
        <section className="mb-4 rounded-xl border border-line bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-md font-semibold text-ink">Money</h2>
            <span className="text-2xs text-ink-3">{money.ok && money.demo ? "Sample figures" : "Live from Zirconix"} · official figures</span>
          </div>
          <dl className="mb-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
            {(
              [
                ["Received from investors", zxp.invested, zxp.committed ? `of ${pkr(zxp.committed)} committed` : undefined],
                ["Sent to site", zxp.transferred, "transfers to directors"],
                ["Spent", zxp.spent, "with receipts in Zirconix"],
                ["With directors", pos.withDirectors, "sent, receipts to come"],
                ["Left", pos.left, "received − spent"],
              ] as const
            ).map(([k, v, sub]) => (
              <div key={k}>
                <dt className="text-2xs text-ink-3">{k}</dt>
                <dd className={cn("tabular text-lg font-semibold", v < 0 ? "text-danger" : "text-ink")}>{pkr(v)}</dd>
                {sub && <dd className="text-2xs text-ink-3">{sub}</dd>}
              </div>
            ))}
          </dl>
          <MoneyBar invested={zxp.invested} transferred={zxp.transferred} spent={zxp.spent} committed={zxp.committed} />
          <p className="mt-3 border-t border-line pt-3 text-xs text-ink-2">
            Site-reported costs (ledger below): <strong className="tabular text-ink">{pkr(t.spent)}</strong> · receipted in Zirconix: <strong className="tabular text-ink">{pkr(zxp.spent)}</strong>
            {Math.abs(t.spent - zxp.spent) >= 1 && (
              <span className={cn("ml-1", t.spent > zxp.spent ? "text-warn" : "text-ink-3")}>
                · {pkr(Math.abs(t.spent - zxp.spent))} {t.spent > zxp.spent ? "of site costs have no receipt in Zirconix yet" : "more receipted than the site reported"}
              </span>
            )}
          </p>
        </section>
      )}

      {/* The figures that make the project accountable, all computed from the ledger. */}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([label, value, sub, tone]) => (
          <div key={label} className="rounded-xl border border-line bg-surface px-4 py-3">
            <dt className="text-xs text-ink-3">{label}</dt>
            <dd className={cn("tabular mt-0.5 text-xl font-semibold", tone === "warn" ? "text-warn" : tone === "ok" ? "text-ok" : "text-ink")}>{value}</dd>
            {sub && <dd className="mt-0.5 truncate text-2xs text-ink-3">{sub}</dd>}
          </div>
        ))}
      </dl>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Panel title="Ledger" description="Every entry, newest first. Wrong entries are voided, never deleted." bodyClassName="p-0">
          <nav className="flex gap-1 overflow-x-auto border-b border-line px-3 py-2" aria-label="Filter entries">
            {FILTERS.map(([k, label]) => (
              <Link
                key={k}
                href={k ? `/projects/${p.id}?c=${k}` : `/projects/${p.id}`}
                scroll={false}
                className={cn("whitespace-nowrap rounded-full px-3 py-1 text-xs transition-colors", (filter ?? "") === k ? "bg-ink font-medium text-canvas" : "text-ink-2 hover:bg-surface-2")}
              >
                {label}
              </Link>
            ))}
          </nav>
          {data.entries.length === 0 ? (
            <EmptyState title={filter ? "Nothing of this kind yet" : "No entries yet"}>
              {manage ? "Record the first one with the form: today's labour, fuel or a progress note." : "The project director records site activity here."}
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {data.entries.map((e) => {
                const type = ENTRY_TYPES[e.category];
                const voided = !!e.voidedAt;
                const amount = e.amount === null ? null : Number(e.amount);
                const measure =
                  type.group === "production"
                    ? `${qty(e.quantity)} ${e.unit === "ton" ? "t" : e.unit} ${e.mineral ?? ""}`.trim()
                    : e.quantity !== null && e.rate !== null
                      ? `${qty(e.quantity)} ${e.unit} × ${pkr(Number(e.rate))}`
                      : null;
                return (
                  <li key={e.id} className={cn("flex gap-3 px-4 py-3", voided && "opacity-60")}>
                    <span className="w-14 shrink-0 pt-0.5 text-xs text-ink-3">{formatDate(e.entryDate)}</span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-sm font-medium text-ink", voided && "line-through")}>
                        {type.label}
                        {e.party && <span className="font-normal text-ink-2"> · {e.party}</span>}
                      </span>
                      {measure && <span className={cn("block text-xs text-ink-2", voided && "line-through")}>{measure}</span>}
                      {e.description && <span className="block whitespace-pre-line text-sm text-ink-2">{e.description}</span>}
                      <span className="block text-2xs text-ink-3">
                        {e.createdByName ?? "—"}
                        {voided && <span className="text-danger"> · Voided: {e.voidReason}</span>}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-start gap-1">
                      {amount !== null && (
                        <span className={cn("tabular text-sm", voided ? "line-through text-ink-3" : e.category === "payment_in" ? "font-medium text-ok" : e.category === "payment_out" ? "text-ink-2" : "font-medium text-ink")}>
                          {e.category === "payment_in" ? "+" : ""}
                          {pkr(amount)}
                        </span>
                      )}
                      {manage && !voided && <VoidButton id={Number(e.id)} label={`${type.label}, ${formatDate(e.entryDate)}${amount !== null ? `, ${pkr(amount)}` : ""}`} />}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <aside className="flex flex-col gap-6">
          {manage && (
            <Panel title="New entry">
              <EntryForm projectId={p.id} minerals={data.minerals.map((m) => m.mineral).filter((m) => m !== "—")} />
            </Panel>
          )}

          <Panel title="Where the money went">
            {data.byCategory.length === 0 ? (
              <p className="text-sm text-ink-3">No costs recorded yet.</p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {data.byCategory.map((x) => (
                  <li key={x.category} className="text-sm">
                    <span className="flex justify-between gap-2">
                      <span className="text-ink-2">{ENTRY_TYPES[x.category].label}</span>
                      <span className="tabular font-medium text-ink">{pkr(x.amount)}</span>
                    </span>
                    <span className="mt-1 block h-2 rounded-full bg-surface-2">
                      <span className="block h-full rounded-full bg-ink/80" style={{ width: `${Math.max(2, (x.amount / maxCost) * 100)}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Mineral" bodyClassName="p-0">
            {data.minerals.length === 0 ? (
              <p className="p-4 text-sm text-ink-3">Nothing extracted yet.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-2xs uppercase tracking-wide text-ink-3">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Mineral</th>
                    <th className="px-2 py-2 text-right font-semibold">Mined</th>
                    <th className="px-2 py-2 text-right font-semibold">Sent</th>
                    <th className="px-4 py-2 text-right font-semibold">On site</th>
                  </tr>
                </thead>
                <tbody>
                  {data.minerals.map((m) => (
                    <tr key={m.mineral} className="border-t border-line">
                      <td className="px-4 py-2 font-medium text-ink">{m.mineral}</td>
                      <td className="tabular whitespace-nowrap px-2 py-2 text-right">{formatWeight(m.extractedKg)}</td>
                      <td className="tabular whitespace-nowrap px-2 py-2 text-right">{formatWeight(m.dispatchedKg)}</td>
                      <td className={cn("tabular whitespace-nowrap px-4 py-2 text-right font-medium", m.extractedKg - m.dispatchedKg < 0 ? "text-danger" : "text-ink")}>
                        {formatWeight(m.extractedKg - m.dispatchedKg)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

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
