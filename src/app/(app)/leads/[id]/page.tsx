import { Clock, Eye, FileLock2, Mail, MessageSquare, Phone, Users } from "lucide-react";
import { notFound } from "next/navigation";
import { CopyButton } from "@/components/copy-button";
import { ActionButton, ActionForm, Dialog, SubmitButton } from "@/components/ui/client";
import { Avatar, Badge, Button, Facts, Field, Input, PageHeader, Panel, Select, Textarea } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { cn, compactMoney, formatDate, formatDateTime, timeAgo, ymd } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { grantLink, scoreLead, SOURCE_LABEL, STAGES, STAGE_HINT, STAGE_LABEL, type Stage } from "@/server/services/leads";
import { assignLeadAction, logActivity, moveStageAction, revokeGrantAction, shareDocumentAction, updateLeadAction } from "../actions";
import { LeadFields } from "../lead-fields";

export const metadata = { title: "Lead" };

const ACT_ICON: Record<string, React.ReactNode> = {
  call: <Phone />,
  email: <Mail />,
  meeting: <Users />,
  note: <MessageSquare />,
  data_room: <FileLock2 />,
};

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { session, ctx } = await requireUser("leads.view");
  const manage = can(session.user.role, "leads.manage");

  const data = await withCtx(ctx, async (tx) => {
    const [l] = await tx`select l.*, u.name as owner_name from leads l left join users u on u.id = l.owner_id where l.id = ${id}`;
    if (!l) return null;
    const [activities, grants, docs, users, repeats] = await Promise.all([
      tx`select a.*, u.name as actor from lead_activities a left join users u on u.id = a.actor_id where a.lead_id = ${id} order by a.at desc`,
      tx`select g.*, d.title from data_room_grants g join documents d on d.id = g.document_id where g.lead_id = ${id} order by g.created_at desc`,
      tx`select id, title, confidentiality from documents where deleted_at is null and confidentiality <> 'internal' and category not in ('correspondence','proof_of_completion') order by title`,
      tx`select id, name from users where status = 'active' and role in ('ceo','admin','investor_relations','manager') order by name`,
      tx`select count(*)::int as n from lead_activities where lead_id = ${id} and type = 'system' and body like 'Contacted us again%'`,
    ]);
    return { l, activities, grants, docs, users, repeats: repeats[0].n };
  });
  if (!data) notFound();
  const { l, activities, grants, docs, users } = data;
  const { reasons } = scoreLead(l as unknown as Parameters<typeof scoreLead>[0]);
  const stageIdx = STAGES.indexOf(l.stage);

  return (
    <>
      <PageHeader
        back={{ href: "/leads", label: "Leads" }}
        title={l.entity ?? l.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="tabular font-mono text-sm text-ink-3">{l.ref}</span>
            <span>{l.entity ? l.name : null}</span>
            {l.country && <Badge>{l.country}</Badge>}
            <Badge tone="accent" className="capitalize">
              {l.kind}
            </Badge>
            {data.repeats > 0 && <Badge tone="info">Contacted us {data.repeats + 1} times</Badge>}
          </span>
        }
        actions={
          manage && (
            <Dialog title="Edit lead" wide trigger={<Button>Edit details</Button>}>
              <ActionForm action={updateLeadAction} className="flex flex-col gap-4">
                <input suppressHydrationWarning type="hidden" name="id" value={l.id} />
                <LeadFields lead={l} />
                <SubmitButton>Save</SubmitButton>
              </ActionForm>
            </Dialog>
          )
        }
      />

      {/* Stage stepper */}
      <ol className="mb-6 flex overflow-x-auto rounded-xl border border-line bg-surface p-1" aria-label="Deal stage">
        {STAGES.filter((s) => s !== "lost").map((s, i) => {
          const reached = l.stage !== "lost" && i <= stageIdx;
          const current = s === l.stage;
          return (
            <li key={s} className="min-w-[7.5rem] flex-1">
              {manage ? (
                <form action={async (fd) => { "use server"; await moveStageAction(fd); }}>
                  <input suppressHydrationWarning type="hidden" name="id" value={l.id} />
                  <input suppressHydrationWarning type="hidden" name="stage" value={s} />
                  <button
                    title={STAGE_HINT[s]}
                    aria-current={current ? "step" : undefined}
                    className={cn(
                      "w-full rounded-lg px-3 py-2 text-left text-sm transition-colors",
                      current ? "bg-accent text-on-accent font-semibold" : reached ? "bg-accent-soft text-accent-ink hover:bg-accent-soft/70" : "text-ink-3 hover:bg-surface-2 hover:text-ink"
                    )}
                  >
                    <span className="tabular mr-1.5 text-xs opacity-70">{i + 1}</span>
                    {STAGE_LABEL[s]}
                  </button>
                </form>
              ) : (
                <span className={cn("block rounded-lg px-3 py-2 text-sm", current ? "bg-accent text-on-accent font-semibold" : reached ? "text-accent-ink" : "text-ink-3")}>{STAGE_LABEL[s]}</span>
              )}
            </li>
          );
        })}
      </ol>
      {l.stage === "lost" && (
        <p className="-mt-3 mb-6 rounded-lg bg-surface-2 px-4 py-2 text-sm text-ink-2">
          <strong className="text-ink">Lost.</strong> {l.lostReason}
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-6">
          {l.message && (
            <Panel title="What they asked for" description={`${SOURCE_LABEL[l.source] ?? l.source} · ${formatDateTime(l.createdAt)}`}>
              <p className="whitespace-pre-line text-base leading-relaxed text-ink-2">{l.message}</p>
            </Panel>
          )}

          {manage && (
            <Panel title="Log contact" description="Calls, emails and meetings move a new lead to Qualified automatically.">
              <ActionForm action={logActivity} resetOnSuccess className="flex flex-col gap-3">
                <input suppressHydrationWarning type="hidden" name="id" value={l.id} />
                <div className="flex gap-2">
                  <Select name="type" defaultValue="call" className="w-36" aria-label="Type">
                    <option value="call">Call</option>
                    <option value="email">Email</option>
                    <option value="meeting">Meeting</option>
                    <option value="note">Note</option>
                  </Select>
                  <Input name="followup" type="date" min={ymd(new Date())} aria-label="Next follow-up" title="Next follow-up date" className="w-44" />
                </div>
                <Textarea name="body" placeholder="What was discussed, what they need next…" required className="min-h-20" />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-ink-3">Set a follow-up date and you&apos;ll be reminded that morning.</span>
                  <SubmitButton variant="secondary">Log</SubmitButton>
                </div>
              </ActionForm>
            </Panel>
          )}

          <Panel title="Activity">
            <ol className="flex flex-col gap-4">
              {activities.map((a) => (
                <li key={a.id} className="flex gap-3">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-3 [&_svg]:size-3.5">
                    {ACT_ICON[a.type] ?? <Clock />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="whitespace-pre-line text-sm text-ink">{a.body}</p>
                    <p className="text-xs text-ink-3">
                      {a.actor ?? "Automation"} · {formatDateTime(a.at)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <aside className="flex flex-col gap-6">
          <Panel>
            <div className="flex items-baseline justify-between">
              <p className="text-sm text-ink-3">Lead score</p>
              <p className="tabular text-2xl font-semibold text-ink">
                {l.score}
                <span className="text-sm font-normal text-ink-3">/100</span>
              </p>
            </div>
            <ul className="mt-3 flex flex-col gap-1 text-sm">
              {reasons.map(([r, p]) => (
                <li key={r} className="flex justify-between text-ink-2">
                  {r} <span className="tabular text-ink-3">+{p}</span>
                </li>
              ))}
              {reasons.length === 0 && <li className="text-ink-3">No qualifying signals yet.</li>}
            </ul>
            <div className="mt-4 border-t border-line pt-4">
              <Facts
                items={[
                  ["Email", l.email ? <a href={`mailto:${l.email}`} className="text-accent-ink hover:underline">{l.email}</a> : null],
                  ["Phone", l.phone],
                  ["Sites", l.interestedSites],
                  ["Field visit", l.fieldVisit],
                  ["Ticket", l.estValueUsd ? compactMoney(Number(l.estValueUsd)) : null],
                  ["Last contact", l.lastContactedAt ? timeAgo(l.lastContactedAt) : "Not yet"],
                  ["Follow up", l.nextFollowupAt ? formatDate(l.nextFollowupAt, true) : "—"],
                ]}
              />
            </div>
          </Panel>

          <Panel title="Owner">
            <div className="flex items-center gap-3">
              {l.ownerName && <Avatar name={l.ownerName} size={32} />}
              <p className="font-medium">{l.ownerName ?? "Unassigned"}</p>
            </div>
            {manage && (
              <ActionForm action={assignLeadAction} className="mt-3 flex gap-2">
                <input suppressHydrationWarning type="hidden" name="id" value={l.id} />
                <Select name="ownerId" defaultValue={l.ownerId ?? ""} aria-label="Owner">
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </Select>
                <SubmitButton variant="secondary">Assign</SubmitButton>
              </ActionForm>
            )}
            {manage && l.stage !== "lost" && l.stage !== "won" && (
              <ActionForm action={moveStageAction} className="mt-4 flex flex-col gap-2 border-t border-line pt-4">
                <input suppressHydrationWarning type="hidden" name="id" value={l.id} />
                <input suppressHydrationWarning type="hidden" name="stage" value="lost" />
                <Input name="note" placeholder="Why it didn't go ahead" aria-label="Reason lost" required />
                <SubmitButton variant="danger" size="sm">
                  Mark as lost
                </SubmitButton>
              </ActionForm>
            )}
          </Panel>

          <Panel title="Data room" description="Expiring, watermarked, view-counted links to vault documents.">
            <ul className="flex flex-col gap-3">
              {grants.map((g) => {
                const live = !g.revokedAt && new Date(g.expiresAt) > new Date() && g.views < g.maxViews;
                const url = live ? grantLink(g.tokenEnc) : null;
                return (
                  <li key={g.id} className="rounded-lg border border-line p-3">
                    <p className="text-sm font-medium text-ink">{g.title}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                      <Eye className="size-3.5" /> {g.views}/{g.maxViews} views
                      {g.lastViewedAt && <> · last {timeAgo(g.lastViewedAt)}</>}
                    </p>
                    <p className="text-xs text-ink-3">
                      {g.revokedAt ? "Revoked" : live ? `Expires ${formatDate(g.expiresAt, true)}` : "Expired"}
                    </p>
                    {live && manage && (
                      <div className="mt-2 flex gap-2">
                        {url && <CopyButton text={url} />}
                        <ActionButton action={revokeGrantAction} fields={{ grantId: g.id }} variant="ghost" confirm="Revoke this link? It stops working at once.">
                          Revoke
                        </ActionButton>
                      </div>
                    )}
                  </li>
                );
              })}
              {grants.length === 0 && <li className="text-sm text-ink-3">Nothing shared yet.</li>}
            </ul>
            {manage && (
              <Dialog title="Share a document" description="The investor gets a private link. Every page carries their name as a watermark." trigger={<Button className="mt-3 w-full">Share a document</Button>}>
                <ActionForm action={shareDocumentAction} className="flex flex-col gap-4">
                  <input suppressHydrationWarning type="hidden" name="id" value={l.id} />
                  <Field label="Document" htmlFor="documentId" hint="Restricted documents need the CEO's approval first.">
                    <Select id="documentId" name="documentId" required defaultValue="">
                      <option value="" disabled>
                        Choose from the vault
                      </option>
                      {docs.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                          {d.confidentiality === "restricted" ? " (restricted)" : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Valid for (days)" htmlFor="days">
                      <Input id="days" name="days" type="number" min={1} max={60} defaultValue={7} />
                    </Field>
                    <Field label="Max views" htmlFor="maxViews">
                      <Input id="maxViews" name="maxViews" type="number" min={1} max={100} defaultValue={5} />
                    </Field>
                  </div>
                  <Field label="Message on the viewer page (optional)" htmlFor="message">
                    <Input id="message" name="message" placeholder="e.g. As discussed on our call" />
                  </Field>
                  <SubmitButton>Create link</SubmitButton>
                </ActionForm>
              </Dialog>
            )}
          </Panel>
        </aside>
      </div>
    </>
  );
}
