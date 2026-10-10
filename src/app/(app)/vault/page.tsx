import { FileImage, FileStack, FileText, Lock, Search, Upload } from "lucide-react";
import { FilterForm } from "@/components/filter-form";
import Link from "next/link";
import { Badge, ButtonLink, EmptyState, Input, PageHeader, Select } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { formatDate } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { CATEGORIES, CATEGORY_LABEL } from "@/server/services/documents";
import { CONF } from "./doc-fields";

export const metadata = { title: "Document vault" };

type SP = { q?: string; category?: string; conf?: string };

export default async function VaultPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { session, ctx } = await requireUser("vault.view");
  const sp = await searchParams;
  const q = sp.q?.trim().slice(0, 100);
  const docs = await withCtx(
    ctx,
    (tx) => tx`
      select d.id, d.title, d.category, d.confidentiality, d.tags, d.updated_at, d.current_version,
             c.name as company_name, l.name as lease_name, v.mime, v.size_bytes,
             ${q ? tx`ts_headline('simple', coalesce(d.ocr_text, ''), plainto_tsquery('simple', ${q}), 'MaxWords=18, MinWords=8, StartSel=«, StopSel=»')` : tx`null`} as snippet
      from documents d
      left join companies c on c.id = d.company_id
      left join leases l on l.id = d.lease_id
      left join document_versions v on v.document_id = d.id and v.version = d.current_version
      where d.deleted_at is null
        ${q ? tx`and (d.search @@ plainto_tsquery('simple', ${q}) or d.title ilike ${"%" + q.replace(/[%_\\]/g, (m) => "\\" + m) + "%"})` : tx``}
        ${sp.category ? tx`and d.category = ${sp.category}` : tx``}
        ${sp.conf ? tx`and d.confidentiality = ${sp.conf}` : tx``}
      order by ${q ? tx`ts_rank(d.search, plainto_tsquery('simple', ${q})) desc,` : tx``} d.updated_at desc
      limit 300`
  );

  return (
    <>
      <PageHeader
        title="Document vault"
        description="Every company record in one place: encrypted at rest, versioned, searchable inside scanned text, and visible only to the roles allowed to see it."
        actions={
          can(session.user.role, "vault.manage") && (
            <ButtonLink href="/vault/upload" variant="primary">
              <Upload /> Upload
            </ButtonLink>
          )
        }
      />
      <FilterForm action="/vault" className="mb-5 grid grid-cols-2 gap-2 sm:flex sm:flex-row">
        <div className="relative col-span-2 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <Input type="search" name="q" defaultValue={q} placeholder="Search titles, tags and the text inside documents…" className="pl-9" />
        </div>
        <Select name="category" defaultValue={sp.category ?? ""} className="sm:w-52" aria-label="Category">
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </Select>
        <Select name="conf" defaultValue={sp.conf ?? ""} className="sm:w-44" aria-label="Access level">
          <option value="">Any access level</option>
          {Object.entries(CONF).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
        <button className="sr-only">Search</button>
      </FilterForm>

      {docs.length === 0 ? (
        <EmptyState icon={<FileStack />} title={q ? `Nothing matches "${q}"` : "The vault is empty"} className="rounded-xl border border-line bg-surface">
          {q ? "Search looks inside the text of PDFs and scanned letters too. Try a reference number or a place name." : "Upload licences, deeds, reports and SECP records."}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {docs.map((d) => (
            <li key={d.id}>
              <Link href={`/vault/${d.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-sunk">
                <span className="mt-0.5 text-ink-3">{d.mime?.startsWith("image/") ? <FileImage className="size-5" /> : <FileText className="size-5" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{d.title}</span>
                  <span className="block truncate text-xs text-ink-3">
                    {[CATEGORY_LABEL[d.category], d.companyName, d.leaseName, d.currentVersion > 1 ? `v${d.currentVersion}` : null].filter(Boolean).join(" · ")}
                  </span>
                  {d.snippet && d.snippet.includes("«") && (
                    <span className="mt-1 block text-xs text-ink-2">
                      {d.snippet.split(/(«[^»]*»)/).map((part: string, i: number) =>
                        part.startsWith("«") ? (
                          <mark key={i} className="rounded bg-accent-soft px-0.5 text-ink">
                            {part.slice(1, -1)}
                          </mark>
                        ) : (
                          part
                        )
                      )}
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <Badge tone={d.confidentiality === "restricted" ? "danger" : d.confidentiality === "confidential" ? "warn" : d.confidentiality === "public" ? "ok" : "neutral"}>
                    {d.confidentiality === "restricted" && <Lock className="size-3" />}
                    {CONF[d.confidentiality].label}
                  </Badge>
                  <span className="text-xs text-ink-3">{formatDate(d.updatedAt)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

