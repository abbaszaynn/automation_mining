import { ArrowRight, Globe, KeyRound, Megaphone, MessagesSquare, Newspaper, Phone, ScrollText, Image as ImageIcon, UsersRound } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/ui/client";
import { Badge, PageHeader, Panel } from "@/components/ui/primitives";
import { timeAgo } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { env } from "@/server/env";
import { CMS_TYPES, CMS_TYPE_LABEL, WEBSITE_READS, type CmsType } from "@/server/services/cms";
import { refreshWebsite } from "./actions";

export const metadata = { title: "Website" };

const ICON: Record<CmsType, React.ReactNode> = {
  news: <Newspaper />,
  gallery: <ImageIcon />,
  document: <ScrollText />,
  faq: <MessagesSquare />,
  director: <UsersRound />,
  announcement: <Megaphone />,
  setting: <Phone />,
};

export default async function WebsiteHome() {
  const { ctx } = await requireUser("website.manage");
  const { counts, recent, key, leads } = await withCtx(ctx, async (tx) => ({
    counts: await tx`
      select type, count(*) filter (where status = 'published')::int as published,
             count(*) filter (where status = 'draft')::int as drafts,
             count(*) filter (where status = 'scheduled')::int as scheduled,
             count(*) filter (where status = 'published' and data is distinct from (published_data - 'title'))::int as changed
      from cms_entries group by type`,
    recent: await tx`select e.id, e.type, e.title, e.status, e.updated_at, u.name as by from cms_entries e left join users u on u.id = e.updated_by order by e.updated_at desc limit 6`,
    key: (await tx`select name, key_prefix, last_used_at from api_keys where revoked_at is null order by last_used_at desc nulls last limit 1`)[0],
    leads: (await tx`select count(*)::int as n from leads where source like 'website%' and created_at > now() - interval '30 days'`.catch(() => [{ n: null }]))[0]?.n,
  }));
  const c = Object.fromEntries(counts.map((r) => [r.type, r])) as Record<string, { published: number; drafts: number; scheduled: number; changed: number }>;

  return (
    <>
      <PageHeader
        title="Website"
        description="Edit what gbmines.com shows without touching code. Changes stay as drafts until you publish; every version is kept and can be restored."
        actions={
          <ActionButton action={refreshWebsite} size="md">
            <Globe /> Refresh website now
          </ActionButton>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <ul className="grid gap-3 sm:grid-cols-2">
          {CMS_TYPES.map((t) => {
            const r = c[t] ?? { published: 0, drafts: 0, scheduled: 0, changed: 0 };
            return (
              <li key={t}>
                <Link href={`/website/${t}`} className="group flex h-full items-start gap-3 rounded-xl border border-line bg-surface p-4 transition-colors hover:border-line-strong hover:bg-sunk">
                  <span className="mt-0.5 text-ink-3 [&_svg]:size-5 group-hover:text-accent">{ICON[t]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between font-semibold text-ink">
                      {CMS_TYPE_LABEL[t].many}
                      <ArrowRight className="size-4 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
                    </span>
                    <span className="block text-sm text-ink-3">{CMS_TYPE_LABEL[t].hint}</span>
                    <span className="mt-2 flex flex-wrap gap-1.5">
                      <Badge tone="ok">{r.published} live</Badge>
                      {r.drafts > 0 && <Badge>{r.drafts} draft</Badge>}
                      {r.scheduled > 0 && <Badge tone="info">{r.scheduled} scheduled</Badge>}
                      {r.changed > 0 && <Badge tone="warn">{r.changed} unpublished edits</Badge>}
                      {!WEBSITE_READS.includes(t) && <Badge tone="info">Website connection pending</Badge>}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>

        <aside className="flex flex-col gap-6">
          <Panel title="Connection to gbmines.com">
            <ul className="flex flex-col gap-3 text-sm">
              <li className="flex items-start gap-2">
                <KeyRound className="mt-0.5 size-4 text-ink-3" />
                <span>
                  API key <code className="font-mono text-xs">dzk_{key?.keyPrefix ?? "—"}…</code>
                  <span className="block text-xs text-ink-3">{key?.lastUsedAt ? `Last used ${timeAgo(key.lastUsedAt)}` : "Not used yet: connect the website (see docs/website-integration.md)"}</span>
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Globe className="mt-0.5 size-4 text-ink-3" />
                <span>
                  Instant refresh {env.websiteRevalidateUrl ? <Badge tone="ok">configured</Badge> : <Badge tone="warn">not set</Badge>}
                  <span className="block break-all text-xs text-ink-3">{env.websiteRevalidateUrl ?? "Set WEBSITE_REVALIDATE_URL"}</span>
                </span>
              </li>
              {leads !== null && (
                <li className="text-ink-2">
                  <strong className="text-ink">{leads}</strong> website leads in the last 30 days.{" "}
                  <Link href="/leads" className="text-accent-ink hover:underline">
                    Open leads
                  </Link>
                </li>
              )}
            </ul>
          </Panel>
          <Panel title="Recent edits" bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {recent.map((r) => (
                <li key={r.id}>
                  <Link href={`/website/${r.type}/${r.id}`} className="block px-4 py-2.5 hover:bg-sunk">
                    <span className="block truncate text-sm font-medium">{r.title}</span>
                    <span className="block text-xs text-ink-3">
                      {CMS_TYPE_LABEL[r.type as CmsType].one} · {r.status} · {r.by ?? "import"} · {timeAgo(r.updatedAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </aside>
      </div>
    </>
  );
}
