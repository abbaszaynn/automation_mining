import { ArrowRight, CalendarClock, CheckCircle2, Search } from "lucide-react";
import { AnnouncementPill, GlowFrame, GradientHeading, HeroSection, saasButtonClass } from "@/components/ui/saa-s-template";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DeadlineHorizon } from "@/components/charts/deadline-horizon";
import { ActionButton } from "@/components/ui/client";
import { Avatar, Badge, ButtonLink, Dot, EmptyState, Panel } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { cn, compactMoney, daysFromToday, dueLabel, formatDate, plural, timeAgo } from "@/lib/utils";
import { getSession, requireUser } from "@/server/auth/session";
import { loadDashboard } from "@/server/queries/dashboard";
import { STAGES, STAGE_LABEL, type Stage } from "@/server/services/leads";
import { decideApproval } from "./approvals/actions";

export const metadata = { title: "Command center" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Karachi" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function CommandCenter() {
  const s = await getSession();
  if (s && !can(s.user.role, "dashboard.view")) redirect(s.user.role === "web_editor" ? "/website" : "/my-work");
  const { session, ctx } = await requireUser("dashboard.view");
  const d = await loadDashboard(ctx);
  const canDecide = can(session.user.role, "approvals.decide");

  const overdue = d.open.filter((t) => daysFromToday(t.dueAt) < 0);
  const thisWeek = d.open.filter((t) => {
    const n = daysFromToday(t.dueAt);
    return n >= 0 && n <= 7;
  });
  const committee = thisWeek.find((t) => t.kind === "committee");
  const oldest = overdue[0];
  const topLead = d.hotLeads[0];

  const stageCount = Object.fromEntries(d.pipeline.map((p) => [p.stage, p])) as Record<string, { n: number; value: number }>;
  const activeStages = STAGES.filter((s) => s !== "lost");
  const maxStage = Math.max(1, ...activeStages.map((s) => stageCount[s]?.n ?? 0));
  const openValue = activeStages.filter((s) => s !== "won").reduce((a, s) => a + (stageCount[s]?.value ?? 0), 0);

  return (
    <div className="flex flex-col gap-12">
      {/* ── Hero: the morning brief, in the SaaS-template layout ───────────── */}
      <HeroSection>
        {overdue.length > 0 && oldest ? (
          <AnnouncementPill tone="danger" href="/deadlines?view=overdue" cta="Review">
            {plural(overdue.length, "deadline")} overdue · oldest: {oldest.title}
          </AnnouncementPill>
        ) : canDecide && d.approvals.length > 0 ? (
          <AnnouncementPill href="#approvals" cta="Decide">
            {plural(d.approvals.length, "approval")} waiting for you
          </AnnouncementPill>
        ) : (
          <AnnouncementPill href="/deadlines" cta="Open deadlines">
            Nothing overdue across the group
          </AnnouncementPill>
        )}

        <p className="mt-8 text-sm text-ink-3">
          {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Karachi" })}
        </p>
        <GradientHeading className="mt-3">
          {greeting()}, <br className="hidden sm:block" />
          {session.user.name.split(" ")[0]}.
        </GradientHeading>

        <div className="mt-6 max-w-2xl space-y-2 text-center text-sm leading-relaxed text-ink-2 md:text-base">
          <p>
            {overdue.length === 0 ? (
              <>Nothing is overdue. </>
            ) : (
              <>
                <Link href="/deadlines?view=overdue" className="font-medium text-danger underline-offset-4 hover:underline">
                  {plural(overdue.length, "deadline")} {overdue.length === 1 ? "is" : "are"} overdue
                </Link>
                {oldest?.ownerName ? <> (oldest with {oldest.ownerName})</> : null}.{" "}
              </>
            )}
            {thisWeek.length > 0 && <>{plural(thisWeek.length, "more is", "more are")} due this week. </>}
            {committee && (
              <>
                <Link href={`/deadlines/${committee.id}`} className="font-medium text-ink hover:underline">
                  {committee.title}
                </Link>{" "}
                is {dueLabel(committee.dueAt).toLowerCase().replace("due ", "")}.
              </>
            )}
          </p>
          <p>
            {d.leadStats.week > 0 ? <>{plural(d.leadStats.week, "new lead")} this week</> : <>No new leads this week</>}
            {topLead && (
              <>
                ; strongest:{" "}
                <Link href={`/leads/${topLead.id}`} className="font-medium text-ink hover:underline">
                  {topLead.entity ?? topLead.name}
                </Link>
                {topLead.country ? ` (${topLead.country}, ${topLead.score}/100)` : ` (${topLead.score}/100)`}
              </>
            )}
            .{" "}
            {d.leadStats.stale > 0 && (
              <Link href="/leads?stage=new" className="font-medium text-warn hover:underline">
                {plural(d.leadStats.stale, "lead is", "leads are")} waiting for a first reply.
              </Link>
            )}
          </p>
        </div>

        <form
          action="/deadlines"
          className="relative z-10 mt-10 flex h-14 w-full max-w-xl items-center gap-2 rounded-full border border-line-strong bg-surface pl-5 pr-1.5 shadow-card transition-[border-color,box-shadow] focus-within:border-ink-3 focus-within:shadow-pop"
        >
          <Search className="size-4 shrink-0 text-ink-3" aria-hidden />
          <input suppressHydrationWarning
            name="q"
            placeholder='Ask: "What is pending with the Mines Department?"'
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3"
            aria-label="Ask about pending work"
          />
          <button type="submit" className={saasButtonClass("gradient", "default", "h-11 rounded-full px-6")}>
            Ask
          </button>
        </form>
      </HeroSection>

      {/* ── The "preview": live deadline horizon in the template's glow frame ── */}
      <GlowFrame className="mx-auto max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-md font-semibold text-ink">Deadline horizon</h2>
            <p className="text-sm text-ink-3">
              {overdue.length} overdue · {d.open.length - overdue.length} due in the next 30 days
            </p>
          </div>
          <dl className="flex gap-6 text-right">
            {[
              ["Overdue", overdue.length, overdue.length > 0],
              ["This week", thisWeek.length, false],
              ["New leads", d.leadStats.week, false],
              ["Letters to confirm", d.letters.triage, false],
            ].map(([label, value, alert]) => (
              <div key={label as string} className="hidden sm:block">
                <dt className="text-2xs uppercase tracking-wide text-ink-3">{label}</dt>
                <dd className={cn("tabular text-xl font-medium", alert ? "text-danger" : "text-ink")}>{value as number}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="px-5 pb-4 pt-5">
          <DeadlineHorizon
            tasks={d.open.map((t) => ({ id: t.id, ref: t.ref, title: t.title, dueAt: t.dueAt.toISOString(), priority: t.priority, ownerName: t.ownerName }))}
          />
        {thisWeek.length + overdue.length > 0 && (
          <ul className="mt-4 divide-y divide-line border-t border-line">
            {[...overdue, ...thisWeek].slice(0, 6).map((t) => {
              const n = daysFromToday(t.dueAt);
              return (
                <li key={t.id}>
                  <Link href={`/deadlines/${t.id}`} className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2.5 hover:bg-surface-2">
                    <Dot tone={n < 0 ? "danger" : n <= 3 ? "warn" : "neutral"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{t.title}</span>
                      <span className="block truncate text-xs text-ink-3">
                        {t.ref} · {t.companyName ?? "Group"}
                        {t.authority ? ` · ${t.authority}` : ""}
                      </span>
                    </span>
                    {t.escalationLevel > 0 && <Badge tone="danger">Escalated</Badge>}
                    <span className={cn("hidden w-32 text-right text-sm sm:block", n < 0 ? "font-medium text-danger" : n <= 3 ? "text-warn" : "text-ink-2")}>
                      {dueLabel(t.dueAt)}
                    </span>
                    <span className="hidden w-28 truncate text-right text-sm text-ink-3 md:block">{t.ownerName ?? "Unassigned"}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
          <div className="mt-3 flex justify-end">
            <ButtonLink href="/deadlines" variant="ghost" size="sm">
              All deadlines <ArrowRight />
            </ButtonLink>
          </div>
        </div>
      </GlowFrame>

      {/* ── Approvals ─────────────────────────────────────────────────────── */}
      {canDecide && d.approvals.length > 0 && (
        <Panel id="approvals" title="Waiting for your decision" description="Approving runs the next step automatically." bodyClassName="p-0">
          <ul>
            {d.approvals.map((a) => (
              <li key={a.id} className="flex flex-col gap-3 border-b border-line px-4 py-3.5 last:border-0 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{a.title}</p>
                  <p className="mt-0.5 text-sm text-ink-2">{a.detail}</p>
                  <p className="mt-1 text-xs text-ink-3">
                    Asked by {a.requestedBy ?? "system"} · {timeAgo(a.createdAt)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <ActionButton action={decideApproval} fields={{ id: a.id, decision: "rejected" }} confirm="Reject this request?" size="md">
                    Reject
                  </ActionButton>
                  <ActionButton action={decideApproval} fields={{ id: a.id, decision: "approved" }} variant="primary" size="md">
                    Approve
                  </ActionButton>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        {/* ── By company ─────────────────────────────────────────────────── */}
        <Panel title="By company" description="Open work, lateness and on-time rate over the last 30 days" bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-2xs uppercase tracking-wide text-ink-3">
                  <th className="px-4 py-2 font-semibold">Company</th>
                  <th className="px-3 py-2 text-right font-semibold">Open</th>
                  <th className="px-3 py-2 text-right font-semibold">Overdue</th>
                  <th className="px-3 py-2 text-right font-semibold">This week</th>
                  <th className="px-3 py-2 text-right font-semibold">On time</th>
                  <th className="px-4 py-2 text-right font-semibold">Renewals ≤180d</th>
                </tr>
              </thead>
              <tbody>
                {d.byCompany.map((c) => {
                  const rate = c.done30 ? Math.round((c.ontime30 / c.done30) * 100) : null;
                  return (
                    <tr key={c.id} className="border-t border-line">
                      <td className="px-4 py-2.5 font-medium text-ink">{c.name}</td>
                      <td className="tabular px-3 py-2.5 text-right">{c.open}</td>
                      <td className={cn("tabular px-3 py-2.5 text-right", c.overdue > 0 ? "font-semibold text-danger" : "text-ink-3")}>{c.overdue}</td>
                      <td className="tabular px-3 py-2.5 text-right">{c.week}</td>
                      <td className="tabular px-3 py-2.5 text-right text-ink-2">{rate === null ? "—" : `${rate}%`}</td>
                      <td className={cn("tabular px-4 py-2.5 text-right", c.renewals > 0 ? "font-medium text-warn" : "text-ink-3")}>{c.renewals}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        {/* ── Investor pipeline ──────────────────────────────────────────── */}
        <Panel
          title="Investor pipeline"
          description={openValue > 0 ? `${compactMoney(openValue)} indicated across open deals` : "Leads from the website and staff"}
          actions={
            <ButtonLink href="/leads" variant="ghost" size="sm">
              Open <ArrowRight />
            </ButtonLink>
          }
        >
          <ul className="flex flex-col gap-2">
            {activeStages.map((s) => {
              const n = stageCount[s]?.n ?? 0;
              return (
                <li key={s}>
                  <Link href={`/leads?stage=${s}`} className="group grid grid-cols-[6.5rem_1fr_2rem] items-center gap-3 text-sm" title={`${STAGE_LABEL[s as Stage]}: ${n}`}>
                    <span className="text-ink-2 group-hover:text-ink">{STAGE_LABEL[s as Stage]}</span>
                    <span className="h-3 rounded-[4px] bg-surface-2">
                      <span
                        className={cn("block h-full rounded-[4px] transition-[width] duration-300", s === "won" ? "bg-ok" : "bg-accent")}
                        style={{ width: `${n ? Math.max(4, (n / maxStage) * 100) : 0}%` }}
                      />
                    </span>
                    <span className="tabular text-right font-medium text-ink">{n}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <ul className="mt-4 divide-y divide-line border-t border-line">
            {d.hotLeads.slice(0, 3).map((l) => (
              <li key={l.id}>
                <Link href={`/leads/${l.id}`} className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 hover:bg-surface-2">
                  <Avatar name={l.name} size={26} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{l.entity ?? l.name}</span>
                    <span className="block truncate text-xs text-ink-3">
                      {l.country ?? "—"} · {STAGE_LABEL[l.stage as Stage]} · {timeAgo(l.createdAt)}
                    </span>
                  </span>
                  <span className="tabular text-sm font-semibold text-ink-2" title="Lead score out of 100">
                    {l.score}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Panel
          title="Leases & renewals"
          description={`${d.leaseStats.active} of ${d.leaseStats.total} licences active · ${Math.round(d.leaseStats.hectares).toLocaleString()} ha held`}
          actions={
            <ButtonLink href="/leases" variant="ghost" size="sm">
              Register <ArrowRight />
            </ButtonLink>
          }
          bodyClassName="p-0"
        >
          {d.renewals.length === 0 ? (
            <EmptyState icon={<CalendarClock />} title="No renewals in the next six months" />
          ) : (
            <ul className="divide-y divide-line">
              {d.renewals.map((l) => {
                const n = daysFromToday(l.expiresOn);
                return (
                  <li key={l.id}>
                    <Link href={`/leases/${l.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                      <Dot tone={n < 0 ? "danger" : n <= 90 ? "warn" : "neutral"} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{l.name}</span>
                        <span className="block truncate text-xs text-ink-3">
                          {l.leaseNo} · {l.companyName}
                        </span>
                      </span>
                      <span className={cn("text-sm", n < 0 ? "font-medium text-danger" : n <= 90 ? "text-warn" : "text-ink-2")}>
                        {n < 0 ? `Expired ${formatDate(l.expiresOn)}` : `Expires in ${n} days`}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Recently completed" description="Closed with proof on file" bodyClassName="p-0">
          {d.completed.length === 0 ? (
            <EmptyState icon={<CheckCircle2 />} title="Nothing closed yet">
              When someone uploads proof and closes a task, it shows here and you get a message.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {d.completed.map((t) => {
                const late = new Date(t.completedAt) > new Date(t.dueAt);
                return (
                  <li key={t.id}>
                    <Link href={`/deadlines/${t.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                      <CheckCircle2 className={cn("size-4 shrink-0", late ? "text-warn" : "text-ok")} aria-label={late ? "Late" : "On time"} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{t.title}</span>
                        <span className="block truncate text-xs text-ink-3">
                          {t.byName ?? "—"} · {timeAgo(t.completedAt)} · {late ? "after deadline" : "on time"}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
