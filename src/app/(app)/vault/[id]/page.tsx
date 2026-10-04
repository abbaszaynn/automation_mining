import { Download, Lock } from "lucide-react";
import { notFound } from "next/navigation";
import { ActionButton, ActionForm, Dialog, SubmitButton } from "@/components/ui/client";
import { Badge, Button, ButtonLink, Facts, Field, Input, PageHeader, Panel } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { formatDateTime, timeAgo } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { CATEGORY_LABEL } from "@/server/services/documents";
import { archiveDocument, updateDocumentMeta, uploadVersion } from "../actions";
import { CONF, DocFields } from "../doc-fields";

export const metadata = { title: "Document" };

function size(n: number) {
  return n > 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`;
}

export default async function DocPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { session, ctx } = await requireUser("vault.view");
  const data = await withCtx(ctx, async (tx) => {
    const [d] = await tx`
      select d.*, c.name as company_name, l.name as lease_name, u.name as created_by_name
      from documents d left join companies c on c.id = d.company_id left join leases l on l.id = d.lease_id
      left join users u on u.id = d.created_by where d.id = ${id} and d.deleted_at is null`;
    if (!d) return null;
    const versions = await tx`select v.*, u.name as by_name from document_versions v left join users u on u.id = v.uploaded_by where v.document_id = ${id} order by v.version desc`;
    const views = await tx`select count(*)::int as n from audit_log where entity = 'document' and entity_id = ${id} and action in ('document.viewed','document.downloaded')`.catch(() => [{ n: null }]);
    const companies = await tx<{ id: string; name: string }[]>`select id, name from companies order by name`;
    const leases = await tx<{ id: string; name: string }[]>`select id, name from leases order by name`;
    return { d, versions, views: views[0]?.n as number | null, companies, leases };
  });
  if (!data) notFound();
  const { d, versions } = data;
  const current = versions[0];
  const manage = can(session.user.role, "vault.manage");
  const canRestrict = ["ceo", "admin"].includes(session.user.role);
  const file = `/vault/${d.id}/file`;

  return (
    <>
      <PageHeader
        back={{ href: "/vault", label: "Vault" }}
        title={d.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={d.confidentiality === "restricted" ? "danger" : d.confidentiality === "confidential" ? "warn" : d.confidentiality === "public" ? "ok" : "neutral"}>
              {d.confidentiality === "restricted" && <Lock className="size-3" />}
              {CONF[d.confidentiality].label}
            </Badge>
            <span>{CATEGORY_LABEL[d.category]}</span>
            {d.tags.map((t: string) => (
              <Badge key={t}>{t}</Badge>
            ))}
          </span>
        }
        actions={
          <>
            <ButtonLink href={file} prefetch={false}>
              <Download /> Download
            </ButtonLink>
            {manage && (
              <Dialog title="Edit details" wide trigger={<Button>Edit</Button>}>
                <ActionForm action={updateDocumentMeta} className="flex flex-col gap-4">
                  <input suppressHydrationWarning type="hidden" name="id" value={d.id} />
                  <DocFields doc={d} companies={data.companies} leases={data.leases} canRestrict={canRestrict} />
                  <SubmitButton>Save</SubmitButton>
                </ActionForm>
              </Dialog>
            )}
          </>
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel bodyClassName="p-0">
          {current?.mime === "application/pdf" ? (
            <iframe src={`${file}?inline=1`} title={d.title} className="h-[78vh] w-full rounded-xl bg-sunk" />
          ) : current?.mime.startsWith("image/") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`${file}?inline=1`} alt={d.title} className="max-h-[78vh] w-full rounded-xl bg-sunk object-contain" />
          ) : (
            <div className="p-6 text-sm text-ink-2">No preview for this file type. Use Download.</div>
          )}
        </Panel>
        <aside className="flex flex-col gap-6">
          <Panel>
            <Facts
              items={[
                ["Company", d.companyName ?? "Group-wide"],
                ["Lease", d.leaseName],
                ["File", current ? `${current.filename} · ${size(Number(current.sizeBytes))}` : null],
                ["SHA-256", current ? <code className="break-all font-mono text-2xs text-ink-3">{current.sha256}</code> : null],
                ["Added", `${formatDateTime(d.createdAt)}${d.createdByName ? ` by ${d.createdByName}` : ""}`],
                ...(canRestrict ? ([["Opened", `${data.views ?? 0} times (logged)`]] as [string, string][]) : []),
              ]}
            />
          </Panel>
          <Panel title="Versions" bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {versions.map((v) => (
                <li key={v.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="tabular w-8 font-mono text-ink-3">v{v.version}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{v.note ?? v.filename}</span>
                    <span className="block text-xs text-ink-3">
                      {v.byName ?? "Import"} · {timeAgo(v.uploadedAt)}
                    </span>
                  </span>
                  <a href={`${file}?v=${v.version}`} className="text-xs font-medium text-accent-ink hover:underline">
                    Get
                  </a>
                </li>
              ))}
            </ul>
            {manage && (
              <ActionForm action={uploadVersion} resetOnSuccess className="flex flex-col gap-2 border-t border-line p-4">
                <input suppressHydrationWarning type="hidden" name="id" value={d.id} />
                <Field label="Upload a new version" htmlFor="file">
                  <Input id="file" name="file" type="file" required className="h-auto py-1.5" />
                </Field>
                <Input name="note" placeholder="What changed (optional)" aria-label="Version note" />
                <SubmitButton variant="secondary">Upload version</SubmitButton>
              </ActionForm>
            )}
          </Panel>
          {manage && (
            <ActionButton action={archiveDocument} fields={{ id: d.id }} variant="danger" size="md" confirm="Remove this document from the vault?" redirectTo="/vault">
              Remove from vault
            </ActionButton>
          )}
        </aside>
      </div>
    </>
  );
}
