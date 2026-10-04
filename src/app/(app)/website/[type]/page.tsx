import { Plus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui/primitives";
import { formatDate, timeAgo } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { websiteUrl } from "@/server/env";
import { CMS_TYPES, CMS_TYPE_LABEL, type CmsType } from "@/server/services/cms";

export const metadata = { title: "Website content" };

export default async function CmsList({ params }: { params: Promise<{ type: string }> }) {
  const { type } = await params;
  if (!CMS_TYPES.includes(type as CmsType)) notFound();
  const t = type as CmsType;
  const { ctx } = await requireUser("website.manage");
  const rows = await withCtx(
    ctx,
    (tx) => tx`
      select id, title, slug, status, updated_at, published_at, scheduled_for, data, sort_order,
             (status = 'published' and data is distinct from (published_data - 'title')) as changed
      from cms_entries where type = ${t}
      order by status = 'archived', sort_order, updated_at desc`
  );
  const label = CMS_TYPE_LABEL[t];

  return (
    <>
      <PageHeader
        back={{ href: "/website", label: "Website" }}
        title={label.many}
        description={label.hint}
        actions={
          <ButtonLink href={`/website/${t}/new`} variant="primary">
            <Plus /> New {label.one.toLowerCase()}
          </ButtonLink>
        }
      />
      {rows.length === 0 ? (
        <EmptyState title={`No ${label.many.toLowerCase()} yet`} className="rounded-xl border border-line bg-surface" />
      ) : t === "gallery" ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/website/${t}/${r.id}`} className="group block overflow-hidden rounded-xl border border-line bg-surface hover:border-line-strong">
                <div className="aspect-[4/3] overflow-hidden bg-surface-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={String(r.data.url ?? "").startsWith("/") ? `${websiteUrl}${r.data.url}` : String(r.data.url ?? "")} alt="" loading="lazy" className="size-full object-cover" />
                </div>
                <div className="p-2.5">
                  <p className="truncate text-sm font-medium">{r.title}</p>
                  <p className="truncate text-xs text-ink-3">{String(r.data.companyName ?? "")}</p>
                  <StatusBadge status={r.status} changed={r.changed} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/website/${t}/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-sunk">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{r.title}</span>
                  <span className="block truncate text-xs text-ink-3">
                    {t === "news" && r.data.publishDate ? `${formatDate(String(r.data.publishDate), true)} · ` : ""}
                    {t === "setting" ? String(r.data.value ?? "") : t === "faq" ? String(r.data.answer ?? "").slice(0, 120) : `/${r.slug}`}
                  </span>
                </span>
                <span className="hidden text-xs text-ink-3 sm:block">edited {timeAgo(r.updatedAt)}</span>
                <StatusBadge status={r.status} changed={r.changed} scheduled={r.scheduledFor} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function StatusBadge({ status, changed, scheduled }: { status: string; changed?: boolean; scheduled?: Date | null }) {
  if (status === "published" && changed) return <Badge tone="warn">Live · edits pending</Badge>;
  if (status === "published") return <Badge tone="ok">Live</Badge>;
  if (status === "scheduled") return <Badge tone="info">Scheduled {scheduled ? formatDate(scheduled) : ""}</Badge>;
  if (status === "archived") return <Badge>Offline</Badge>;
  return <Badge>Draft</Badge>;
}
