import { Handshake, LayoutList, Plus, Rows3, Search } from "lucide-react";
import { FilterForm } from "@/components/filter-form";
import Link from "next/link";
import { Avatar, Badge, ButtonLink, EmptyState, Input, PageHeader, Select } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { cn, compactMoney, daysFromToday, formatDate, timeAgo } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { SOURCE_LABEL, STAGES, STAGE_HINT, STAGE_LABEL, type Stage } from "@/server/services/leads";

export const metadata = { title: "Leads & investors" };

type SP = { view?: string; stage?: string; q?: string; kind?: string };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { session, ctx } = await requireUser("leads.view");
  const sp = await searchParams;
  const board = sp.view !== "table";
  const like = sp.q ? `%${sp.q.trim().replace(/[%_\\]/g, (m) => "\\" + m)}%` : null;

  const leads = await withCtx(
    ctx,
    (tx) => tx`
      select l.id, l.ref, l.name, l.entity, l.country, l.kind, l.stage, l.score, l.source, l.est_value_usd,
             l.next_followup_at, l.last_contacted_at, l.created_at, l.interested_sites, u.name as owner_name,
             (select count(*)::int from lead_activities a where a.lead_id = l.id) as activity
      from leads l left join users u on u.id = l.owner_id
      where l.duplicate_of is null
        ${sp.stage ? tx`and l.stage = ${sp.stage}` : tx``}
        ${sp.kind ? tx`and l.kind = ${sp.kind}` : tx``}
        ${like ? tx`and concat_ws(' ', l.name, l.entity, l.email, l.country, l.interested_sites, l.message) ilike ${like}` : tx``}
      order by l.score desc, l.created_at desc
      limit 500`
  );

  const qs = (patch: Partial<SP>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/leads?${p}`;
  };
  const visibleStages = sp.stage ? [sp.stage as Stage] : STAGES.filter((s) => s !== "lost");

  return (
    <>
      <PageHeader
        title="Leads & investors"
        description="Every enquiry from the website forms, WhatsApp and referrals. Each new lead gets an owner, a score and a reply deadline of one business day."
        actions={
          <>
            <div className="flex rounded-lg border border-line-strong bg-surface p-0.5">
              <Link href={qs({ view: undefined })} aria-current={board ? "page" : undefined} className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm", board ? "bg-surface-2 font-medium text-ink" : "text-ink-3")}>
                <LayoutList className="size-4 rotate-90" /> Board
              </Link>
              <Link href={qs({ view: "table" })} aria-current={!board ? "page" : undefined} className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm", !board ? "bg-surface-2 font-medium text-ink" : "text-ink-3")}>
                <Rows3 className="size-4" /> Table
              </Link>
            </div>
            {can(session.user.role, "leads.manage") && (
              <ButtonLink href="/leads/new" variant="primary">
                <Plus /> Add lead
              </ButtonLink>
            )}
          </>
        }
      />

      <FilterForm action="/leads" className="mb-5 grid grid-cols-2 gap-2 sm:flex sm:flex-row">
        {!board && <input suppressHydrationWarning type="hidden" name="view" value="table" />}
        <div className="relative col-span-2 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <Input type="search" name="q" defaultValue={sp.q} placeholder="Search name, fund, country, site…" className="pl-9" />
        </div>
        <Select name="kind" defaultValue={sp.kind ?? ""} className="sm:w-40" aria-label="Kind">
          <option value="">All kinds</option>
          <option value="investor">Investors</option>
          <option value="buyer">Buyers</option>
          <option value="partner">Partners</option>
          <option value="general">General</option>
        </Select>
        <Select name="stage" defaultValue={sp.stage ?? ""} className="sm:w-40" aria-label="Stage">
          <option value="">All stages</option>
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABEL[s]}
            </option>
          ))}
        </Select>
        <button className="sr-only">Apply filters</button>
      </FilterForm>

      {leads.length === 0 ? (
        <EmptyState icon={<Handshake />} title="No leads match" className="rounded-xl border border-line bg-surface">
          Website enquiries land here automatically once the gbmines.com forms are connected.
        </EmptyState>
      ) : board ? (
        <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
          <div className="flex min-w-max gap-3">
            {visibleStages.map((s) => {
              const items = leads.filter((l) => l.stage === s);
              const value = items.reduce((a, l) => a + Number(l.estValueUsd ?? 0), 0);
              return (
                <section key={s} className="flex w-72 shrink-0 flex-col rounded-xl bg-surface-2/70 p-2">
                  <header className="px-2 pb-2 pt-1" title={STAGE_HINT[s]}>
                    <p className="flex items-center justify-between text-sm font-semibold text-ink">
                      {STAGE_LABEL[s]} <span className="tabular text-xs font-normal text-ink-3">{items.length}</span>
                    </p>
                    <p className="text-xs text-ink-3">{value > 0 ? `${compactMoney(value)} indicated` : STAGE_HINT[s].split(".")[0]}</p>
                  </header>
                  <ul className="flex flex-col gap-2">
                    {items.map((l) => {
                      const fu = l.nextFollowupAt ? daysFromToday(l.nextFollowupAt) : null;
                      return (
                        <li key={l.id}>
                          <Link href={`/leads/${l.id}`} className="block rounded-lg border border-line bg-surface p-3 shadow-card transition-[border-color,transform] duration-150 hover:-translate-y-px hover:border-line-strong">
                            <div className="flex items-start justify-between gap-2">
                              <p className="min-w-0 text-sm font-semibold leading-snug text-ink">{l.entity ?? l.name}</p>
                              <span
                                className={cn("tabular rounded px-1.5 text-xs font-semibold", l.score >= 60 ? "bg-accent-soft text-accent-ink" : "bg-surface-2 text-ink-2")}
                                title="Lead score out of 100"
                              >
                                {l.score}
                              </span>
                            </div>
                            {l.entity && <p className="truncate text-xs text-ink-2">{l.name}</p>}
                            <p className="mt-1 truncate text-xs text-ink-3">
                              {[l.country, l.interestedSites].filter(Boolean).join(" · ") || "—"}
                            </p>
                            <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                              {l.estValueUsd ? <span className="tabular font-medium text-ink">{compactMoney(Number(l.estValueUsd))}</span> : <span className="capitalize text-ink-3">{l.kind}</span>}
                              {fu !== null && s !== "won" ? (
                                <span className={cn(fu < 0 ? "font-medium text-danger" : fu === 0 ? "text-warn" : "text-ink-3")}>
                                  {fu < 0 ? "Follow-up overdue" : fu === 0 ? "Follow up today" : `Follow up ${formatDate(l.nextFollowupAt)}`}
                                </span>
                              ) : (
                                <span className="text-ink-3">{timeAgo(l.createdAt)}</span>
                              )}
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                    {items.length === 0 && <li className="rounded-lg border border-dashed border-line-strong px-3 py-6 text-center text-xs text-ink-3">No leads at this stage</li>}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-sunk text-left text-2xs uppercase tracking-wide text-ink-3">
                <tr>
                  <th className="px-4 py-2 font-semibold">Lead</th>
                  <th className="px-3 py-2 font-semibold">Country</th>
                  <th className="px-3 py-2 font-semibold">Stage</th>
                  <th className="px-3 py-2 text-right font-semibold">Score</th>
                  <th className="px-3 py-2 text-right font-semibold">Value</th>
                  <th className="px-3 py-2 font-semibold">Source</th>
                  <th className="px-3 py-2 font-semibold">Owner</th>
                  <th className="px-4 py-2 font-semibold">Received</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((l) => (
                  <tr key={l.id} className="border-t border-line hover:bg-sunk">
                    <td className="px-4 py-2.5">
                      <Link href={`/leads/${l.id}`} className="font-medium text-ink hover:underline">
                        {l.entity ?? l.name}
                      </Link>
                      <span className="block text-xs text-ink-3">
                        {l.ref} · {l.name}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-ink-2">{l.country ?? "—"}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone={l.stage === "won" ? "ok" : l.stage === "lost" ? "neutral" : l.stage === "new" ? "accent" : "info"}>{STAGE_LABEL[l.stage as Stage]}</Badge>
                    </td>
                    <td className="tabular px-3 py-2.5 text-right font-medium">{l.score}</td>
                    <td className="tabular px-3 py-2.5 text-right">{l.estValueUsd ? compactMoney(Number(l.estValueUsd)) : "—"}</td>
                    <td className="px-3 py-2.5 text-ink-2">{SOURCE_LABEL[l.source] ?? l.source}</td>
                    <td className="px-3 py-2.5">
                      {l.ownerName ? (
                        <span className="flex items-center gap-2">
                          <Avatar name={l.ownerName} size={20} /> {l.ownerName}
                        </span>
                      ) : (
                        <span className="text-ink-3">Unassigned</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-ink-2">{formatDate(l.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
