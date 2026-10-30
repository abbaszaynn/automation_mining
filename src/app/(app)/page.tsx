import { ArrowRight, CalendarClock, CheckCircle2, Search } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DueText, StageBar } from "@/components/licence-track";
import { ActionButton } from "@/components/ui/client";
import { ButtonLink, Dot, EmptyState, Panel } from "@/components/ui/primitives";
import { LICENCE_STAGES, stageIndex } from "@/lib/licensing";
import { can } from "@/lib/permissions";
import { cn, compactMoney, daysFromToday, dueLabel, plural, timeAgo } from "@/lib/utils";
import { getSession, requireUser } from "@/server/auth/session";
import { loadDashboard } from "@/server/queries/dashboard";
import { STAGES, STAGE_LABEL, type Stage } from "@/server/services/leads";
import { decideApproval } from "./approvals/actions";

export const metadata = { title: "Command center" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Karachi" }).format(new Date()));
  // Pakistan Standard Time (Asia/Karachi is the zone name for all of Pakistan, Islamabad included).
  return h >= 5 && h < 12 ? "Good morning" : h >= 12 && h < 17 ? "Good afternoon" : h >= 17 && h < 21 ? "Good evening" : "Good night";
}

export default async function CommandCenter() {
  const s = await getSession();
  if (s && !can(s.user.role, "dashboard.view")) redirect(s.user.role === "web_editor" ? "/website" : s.user.role === "investor" ? "/portal" : "/my-work");
  const { session, ctx } = await requireUser("dashboard.view");
  const d = await loadDashboard(ctx);
  const canDecide = can(session.user.role, "approvals.decide");

  const overdue = d.open.filter((t) => daysFromToday(t.dueAt) < 0);
  const thisWeek = d.open.filter((t) => {
    const n = daysFromToday(t.dueAt);
    return n >= 0 && n <= 7;
  });

  const stageCount = Object.fromEntries(d.pipeline.map((p) => [p.stage, p])) as Record<string, { n: number; value: number }>;
  const activeStages = STAGES.filter((s) => s !== "lost");
  const openValue = activeStages.filter((s) => s !== "won").reduce((a, s) => a + (stageCount[s]?.value ?? 0), 0);

  // Overdue first, then whatever is due soonest (next 30 days), so the list is never empty while work is coming.
  const attention = [...d.open].sort((a, b) => +new Date(a.dueAt) - +new Date(b.dueAt)).slice(0, 7);
  const nextUp = attention.find((t) => daysFromToday(t.dueAt) >= 0);
  const summary =
    overdue.length > 0
      ? `${plural(overdue.length, "deadline")} overdue${thisWeek.length ? `, ${thisWeek.length} more due this week` : ""}.`
      : thisWeek.length > 0
        ? `Nothing overdue. ${plural(thisWeek.length, "deadline")} due this week.`
        : nextUp
          ? `Nothing overdue. Next: ${nextUp.title}, ${dueLabel(nextUp.dueAt).toLowerCase()}.`
          : "Nothing overdue and nothing due in the next 30 days.";

  return (
    <div className="flex flex-col gap-6">
      {/* ── Greeting: one line of context, then search ───────────────────── */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-ink-3">
            {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Karachi" })}
          </p>
          <h1 className="mt-0.5 text-2xl font-semibold text-ink">
            {greeting()}, {session.user.name.split(" ")[0]}
          </h1>
          <p className={cn("mt-1 text-base", overdue.length > 0 ? "text-danger" : "text-ink-2")}>{summary}</p>
        </div>
        <form
          action="/deadlines"
          className="flex h-10 w-full shrink-0 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 transition-colors focus-within:border-ink-3 sm:w-72"
        >
          <Search className="size-4 shrink-0 text-ink-3" aria-hidden />
          <input
            suppressHydrationWarning
            type="search"
            name="q"
            placeholder="Find work…"
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3 focus-visible:outline-none"
            aria-label="Find work"
          />
        </form>
      </header>

      {/* ── Four numbers; each opens the list behind it ───────────────────── */}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ["Overdue", overdue.length, "/deadlines?view=overdue", overdue.length > 0 ? "danger" : null],
            ["Due this week", thisWeek.length, "/deadlines?view=week", null],
            ["New leads", d.leadStats.week, "/leads", null],
            ["Letters to confirm", d.letters.triage, "/correspondence", null],
          ] as const
        ).map(([label, value, href, tone]) => (
          <Link key={label} href={href} className="rounded-xl border border-line bg-surface px-4 py-3 transition-colors hover:border-line-strong hover:bg-sunk">
            <dt className="text-xs text-ink-3">{label}</dt>
            <dd className={cn("tabular mt-0.5 text-2xl font-semibold", tone === "danger" ? "text-danger" : "text-ink")}>{value}</dd>
          </Link>
        ))}
      </dl>

      {/* ── Decisions waiting (only when there are any) ───────────────────── */}
      {canDecide && d.approvals.length > 0 && (
        <Panel id="approvals" title="Needs your decision" bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {d.approvals.map((a) => (
              <li key={a.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{a.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-sm text-ink-2">{a.detail}</p>
                  <p className="mt-1 text-xs text-ink-3">
                    {a.requestedBy ?? "System"} · {timeAgo(a.createdAt)}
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* ── Main column: what needs attention, then companies ──────────── */}
        <div className="flex flex-col gap-6">
          <Panel
            title="Needs attention"
            actions={
              <ButtonLink href="/deadlines" variant="ghost" size="sm">
                All deadlines <ArrowRight />
              </ButtonLink>
            }
            bodyClassName="p-0"
          >
            {attention.length === 0 ? (
              <EmptyState icon={<CheckCircle2 />} title="You're all clear">
                Nothing is overdue or due in the next 30 days.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {attention.map((t) => {
                  const n = daysFromToday(t.dueAt);
                  return (
                    <li key={t.id}>
                      <Link href={`/deadlines/${t.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-sunk">
                        <Dot tone={n < 0 ? "danger" : n <= 3 ? "warn" : "neutral"} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-ink">{t.title}</span>
                          <span className="block truncate text-xs text-ink-3">
                            <span className={cn("sm:hidden", n < 0 ? "font-medium text-danger" : "text-ink-2")}>{dueLabel(t.dueAt)} · </span>
                            {t.companyName ?? "Group"}
                            {t.ownerName ? ` · ${t.ownerName}` : ""}
                          </span>
                        </span>
                        <span className={cn("hidden shrink-0 text-right text-sm sm:block", n < 0 ? "font-medium text-danger" : "text-ink-2")}>{dueLabel(t.dueAt)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="Companies" bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {d.byCompany.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">{c.name}</span>
                  <span className="tabular text-ink-3">{c.open} open</span>
                  <span className={cn("tabular w-20 text-right", c.overdue > 0 ? "font-medium text-danger" : "text-ink-3")}>
                    {c.overdue} overdue
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>

        {/* ── Side column: renewals and investors ───────────────────────────── */}
        <div className="flex flex-col gap-6">
          <Panel
            title="Mines"
            actions={
              <ButtonLink href="/leases" variant="ghost" size="sm">
                All mines <ArrowRight />
              </ButtonLink>
            }
            bodyClassName="p-0"
          >
            {d.mines.length === 0 ? (
              <EmptyState icon={<CalendarClock />} title="No mines on record" />
            ) : (
              <ul className="divide-y divide-line">
                {d.mines.map((m) => (
                  <li key={m.id}>
                    <Link href={`/leases/${m.id}`} className="block px-4 py-2.5 transition-colors hover:bg-sunk">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate text-sm font-medium text-ink">{m.name}</span>
                        <span className="shrink-0 text-xs text-ink-3">{LICENCE_STAGES[stageIndex(m.stage)]?.short ?? "—"}</span>
                      </span>
                      <StageBar stage={m.stage} className="mt-1.5" />
                      {m.nextStepDue && <DueText due={m.nextStepDue} className="mt-1 block text-xs" />}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Investors"
            description={openValue > 0 ? `${compactMoney(openValue)} indicated in open deals` : undefined}
            actions={
              <ButtonLink href="/leads" variant="ghost" size="sm">
                Leads <ArrowRight />
              </ButtonLink>
            }
            bodyClassName="p-0"
          >
            <div className="grid grid-cols-3 divide-x divide-line border-b border-line text-center">
              {(
                [
                  ["New", stageCount.new?.n ?? 0, "new"],
                  ["In progress", activeStages.filter((s) => s !== "new" && s !== "won").reduce((a, s) => a + (stageCount[s]?.n ?? 0), 0), ""],
                  ["Won", stageCount.won?.n ?? 0, "won"],
                ] as const
              ).map(([label, n, stage]) => (
                <Link key={label} href={stage ? `/leads?stage=${stage}` : "/leads"} className="px-2 py-3 transition-colors hover:bg-sunk">
                  <span className="tabular block text-lg font-semibold text-ink">{n}</span>
                  <span className="block text-xs text-ink-3">{label}</span>
                </Link>
              ))}
            </div>
            <ul className="divide-y divide-line">
              {d.hotLeads.slice(0, 3).map((l) => (
                <li key={l.id}>
                  <Link href={`/leads/${l.id}`} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-sunk">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{l.entity ?? l.name}</span>
                      <span className="block truncate text-xs text-ink-3">
                        {l.country ?? "—"} · {STAGE_LABEL[l.stage as Stage]}
                      </span>
                    </span>
                    <span className="tabular text-sm text-ink-3" title="Lead score out of 100">
                      {l.score}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
