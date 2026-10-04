import { ExternalLink } from "lucide-react";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/ui/client";
import { Badge, PageHeader, Panel } from "@/components/ui/primitives";
import { formatDateTime, timeAgo } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { websiteUrl } from "@/server/env";
import { CMS_TYPES, CMS_TYPE_LABEL, type CmsType } from "@/server/services/cms";
import { restoreEntry, unpublishEntry } from "../../actions";
import { EntryEditor } from "./editor";

export const metadata = { title: "Edit website content" };

const PUBLIC_PATH: Partial<Record<CmsType, (slug: string) => string>> = {
  news: (s) => `/news/${s}`,
  gallery: () => "/gallery",
  document: () => "/documents",
  faq: () => "/faq",
  director: () => "/about",
};

export default async function EditEntry({ params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  if (!CMS_TYPES.includes(type as CmsType)) notFound();
  const t = type as CmsType;
  const isNew = id === "new";
  if (!isNew && !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { ctx } = await requireUser("website.manage");

  const data = await withCtx(ctx, async (tx) => {
    const [entry] = isNew ? [null] : await tx`select *, (status = 'published' and data is distinct from (published_data - 'title')) as changed from cms_entries where id = ${id} and type = ${t}`;
    if (!isNew && !entry) return null;
    const revisions = isNew ? [] : await tx`select r.id, r.version, r.action, r.at, u.name as author from cms_revisions r left join users u on u.id = r.author_id where r.entry_id = ${id} order by r.id desc limit 30`;
    return { entry, revisions };
  });
  if (!data) notFound();
  const { entry, revisions } = data;
  const label = CMS_TYPE_LABEL[t];
  const live = entry?.status === "published" && PUBLIC_PATH[t] ? `${websiteUrl}${PUBLIC_PATH[t]!(entry.slug)}` : null;

  return (
    <>
      <PageHeader
        back={{ href: `/website/${t}`, label: label.many }}
        title={isNew ? `New ${label.one.toLowerCase()}` : (entry?.title ?? "")}
        description={
          entry && (
            <span className="flex flex-wrap items-center gap-2">
              {entry.status === "published" && (entry.changed ? <Badge tone="warn">Live · you have unpublished edits</Badge> : <Badge tone="ok">Live on the website</Badge>)}
              {entry.status === "draft" && <Badge>Draft · not on the website</Badge>}
              {entry.status === "scheduled" && <Badge tone="info">Goes live {formatDateTime(entry.scheduledFor)}</Badge>}
              {entry.status === "archived" && <Badge>Offline</Badge>}
              <span className="text-sm">edited {timeAgo(entry.updatedAt)}</span>
            </span>
          )
        }
        actions={
          live && (
            <a href={live} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-accent-ink hover:underline">
              View on website <ExternalLink className="size-4" />
            </a>
          )
        }
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Panel>
          <EntryEditor
            type={t}
            entry={entry ? { id: entry.id, title: entry.title, slug: entry.slug, sortOrder: entry.sortOrder, status: entry.status, data: entry.data } : null}
            companies={[
              { slug: "durr-zircon", name: "Durr & Zircon Mines Consortium" },
              { slug: "earth-lux-mines", name: "Earth Lux Mines & Minerals (PVT) LTD" },
            ]}
            siteUrl={websiteUrl}
          />
        </Panel>
        {entry && (
          <aside className="flex flex-col gap-6">
            {entry.status === "published" && (
              <ActionButton action={unpublishEntry} fields={{ id: entry.id }} variant="danger" size="md" confirm="Take this off the website?">
                Take offline
              </ActionButton>
            )}
            <Panel title="History" description="Restore any version as the draft." bodyClassName="p-0">
              <ul className="divide-y divide-line">
                {revisions.map((r, i) => (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="tabular w-8 font-mono text-ink-3">v{r.version}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block capitalize">{r.action}</span>
                      <span className="block text-xs text-ink-3">
                        {r.author ?? "import"} · {timeAgo(r.at)}
                      </span>
                    </span>
                    {i > 0 && (
                      <ActionButton action={restoreEntry} fields={{ id: entry.id, revisionId: String(r.id) }} variant="ghost">
                        Restore
                      </ActionButton>
                    )}
                  </li>
                ))}
              </ul>
            </Panel>
          </aside>
        )}
      </div>
    </>
  );
}
