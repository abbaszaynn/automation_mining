import { Loader2 } from "lucide-react";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/auto-refresh";
import { TaskRow } from "@/components/task-list";
import { ActionButton } from "@/components/ui/client";
import { Badge, ButtonLink, Facts, PageHeader, Panel } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { formatDate, formatDateTime } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { lookups } from "@/server/queries/lookups";
import { listTasks } from "@/server/queries/tasks";
import { archiveLetter, rereadLetter } from "../actions";
import { ConfirmLetterForm } from "./confirm-form";

export const metadata = { title: "Letter" };

const VIA: Record<string, string> = { post: "Post", whatsapp: "WhatsApp", email: "Email", hand: "By hand", portal: "Online portal" };

export default async function LetterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { session, ctx } = await requireUser("correspondence.view");

  const data = await withCtx(ctx, async (tx) => {
    const [k] = await tx`
      select k.*, a.name as authority_name, c.name as company_name, l.name as lease_name, u.name as created_by_name,
             v.mime, (select status from jobs j where j.payload->>'correspondenceId' = k.id::text order by j.id desc limit 1) as job_status
      from correspondence k
      left join authorities a on a.id = k.authority_id
      left join companies c on c.id = k.company_id
      left join leases l on l.id = k.lease_id
      left join users u on u.id = k.created_by
      left join documents d on d.id = k.document_id
      left join document_versions v on v.document_id = d.id and v.version = d.current_version
      where k.id = ${id}`;
    if (!k) return null;
    const tasks = await tx`select id from tasks where correspondence_id = ${id}`;
    const rows = tasks.length ? (await listTasks(tx, { view: "all", limit: 50 })).filter((t) => tasks.some((x) => x.id === t.id)) : [];
    const look = await lookups(tx);
    const leases = await tx<{ id: string; name: string; companyId: string }[]>`select id, name, company_id from leases order by name`;
    const [s] = await tx`select value from settings where key = 'compliance.default_owner'`;
    return { k, rows, look, leases, defaultOwner: (s?.value as string) ?? session.user.id };
  });
  if (!data) notFound();
  const { k, rows } = data;
  const manage = can(session.user.role, "correspondence.manage");
  const reading = k.status === "triage" && !k.aiExtraction && k.jobStatus !== "failed";
  const guess = guessCompanyAndLease(k.rawText ?? "", k.aiExtraction?.subject ?? "", data.look.companies, data.leases);
  const title = k.status === "triage" && k.subject === "Reading letter…" && k.aiExtraction?.subject ? k.aiExtraction.subject : k.subject;
  const fileUrl = k.documentId ? `/vault/${k.documentId}/file?inline=1` : null;

  return (
    <>
      <PageHeader
        back={{ href: `/correspondence?view=${k.status === "triage" ? "triage" : k.status === "open" ? "open" : "closed"}`, label: "Correspondence" }}
        title={title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="tabular font-mono text-sm text-ink-3">{k.ref}</span>
            {k.status === "triage" && <Badge tone="accent">Waiting for confirmation</Badge>}
            {k.status === "open" && <Badge tone="info">Actions in progress</Badge>}
            {k.status === "closed" && <Badge tone="ok">All actions done</Badge>}
            {k.status === "archived" && <Badge>Filed</Badge>}
          </span>
        }
        actions={
          manage && k.status !== "triage" && k.status !== "archived" ? (
            <ButtonLink href={`/deadlines/new?letter=${k.id}`}>Add an action</ButtonLink>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel title="The letter" bodyClassName="p-0" actions={fileUrl && <ButtonLink href={fileUrl.replace("?inline=1", "")} size="sm" variant="ghost" prefetch={false}>Download</ButtonLink>}>
          {fileUrl && k.mime?.startsWith("image/") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={fileUrl} alt={`Scan of letter ${k.ref}`} className="max-h-[75vh] w-full rounded-b-xl object-contain bg-sunk" />
          ) : fileUrl && k.mime === "application/pdf" ? (
            <iframe src={fileUrl} title={`Letter ${k.ref}`} className="h-[75vh] w-full rounded-b-xl bg-sunk" />
          ) : (
            <p className="p-4 text-sm text-ink-3">No preview for this file type.</p>
          )}
        </Panel>

        <div className="flex flex-col gap-6">
          {k.status === "triage" && manage && (
            <Panel title="Confirm what this letter asks for" description="Owners get their tasks the moment you confirm; the CEO gets a short WhatsApp summary.">
              {reading ? (
                <div className="flex items-center gap-3 py-6 text-ink-2">
                  <AutoRefresh />
                  <Loader2 className="size-5 animate-spin text-accent" />
                  Reading the letter: text, dates, reference and authority…
                </div>
              ) : (
                <>
                  <ConfirmLetterForm
                    id={k.id}
                    subject={k.subject}
                    companyId={k.companyId ?? guess.companyId}
                    leaseId={k.leaseId ?? guess.leaseId}
                    extraction={k.aiExtraction}
                    authorities={data.look.authorities}
                    companies={data.look.companies}
                    leases={data.leases}
                    users={data.look.users}
                    defaultOwner={data.defaultOwner}
                  />
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4 text-sm">
                    <ActionButton action={rereadLetter} fields={{ id: k.id }}>Read again</ActionButton>
                    <ActionButton action={archiveLetter} fields={{ id: k.id }} variant="ghost" confirm="File this letter with no action?">
                      No action needed, file it
                    </ActionButton>
                  </div>
                </>
              )}
            </Panel>
          )}

          {k.status !== "triage" && (
            <>
              {k.summary && (
                <Panel title="Summary">
                  <p className="text-base leading-relaxed text-ink-2">{k.summary}</p>
                </Panel>
              )}
              <Panel title="Actions" bodyClassName="p-0">
                {rows.length ? (
                  <ul className="divide-y divide-line">
                    {rows.map((t) => (
                      <TaskRow key={t.id} t={t} />
                    ))}
                  </ul>
                ) : (
                  <p className="p-4 text-sm text-ink-3">No actions were created for this letter.</p>
                )}
              </Panel>
            </>
          )}

          <Panel title="Details">
            <Facts
              items={[
                ["From", k.authorityName],
                ["Their ref", k.theirRef],
                ["Letter date", k.letterDate ? formatDate(k.letterDate, true) : null],
                ["Received", `${formatDateTime(k.receivedAt)} · ${VIA[k.receivedVia]}`],
                ["Company", k.companyName ?? "Group-wide"],
                ["Lease", k.leaseName],
                ["Logged by", k.createdByName],
              ]}
            />
          </Panel>

          {k.rawText && (
            <details className="rounded-xl border border-line bg-surface">
              <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-ink-2">Text read from the letter</summary>
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap border-t border-line p-4 font-mono text-xs leading-relaxed text-ink-2">{k.rawText}</pre>
            </details>
          )}
        </div>
      </div>
    </>
  );
}

/**
 * Which group company and lease a letter is about, from the words in it:
 * "Durr Mines and Minerals (Pvt) Ltd" → Durr Mines & Minerals; "Bagicha" →
 * the Bagicha lease. Only suggestions: the admin confirms them in the form.
 */
function guessCompanyAndLease(
  text: string,
  subject: string,
  companies: { id: string; name: string }[],
  leases: { id: string; name: string; companyId: string }[]
): { companyId: string | null; leaseId: string | null } {
  const norm = (x: string) => ` ${x.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim()} `;
  const body = norm(text);
  const subj = norm(subject);
  // A company's first two words ("durr mines", "zircon mines", "earth lux", "durr and zircon").
  const key = (name: string) => norm(name).trim().split(" ").slice(0, name.includes("&") && /consortium/i.test(name) ? 3 : 2).join(" ");
  const company = companies.find((c) => body.includes(` ${key(c.name)} `));
  // A lease's place name: the part before " — ", or its first word ("Shigar Copper Deposit").
  const place = (name: string) => norm(name.split(" — ")[0]).trim().split(" ")[0];
  const named = leases.filter((l) => place(l.name).length > 3 && body.includes(` ${place(l.name)} `));
  // Prefer a place in the subject line; otherwise only an unambiguous mention.
  const lease = named.find((l) => subj.includes(` ${place(l.name)} `)) ?? (named.length === 1 ? named[0] : undefined);
  return { companyId: company?.id ?? lease?.companyId ?? null, leaseId: lease?.id ?? null };
}
