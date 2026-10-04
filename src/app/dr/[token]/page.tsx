import { FileLock2, ShieldCheck } from "lucide-react";
import { headers } from "next/headers";
import { Mark } from "@/components/brand";
import { formatDate } from "@/lib/utils";
import { audit } from "@/server/audit";
import { asSystem, SYSTEM } from "@/server/db";
import { findGrant } from "@/server/services/dataroom";
import { notify } from "@/server/services/notify";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shared document", robots: { index: false, follow: false } };

export default async function DataRoomViewer({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const grant = await findGrant(token);

  if (!grant || grant.views >= grant.maxViews) {
    return (
      <Shell>
        <div className="mx-auto max-w-md py-24 text-center">
          <FileLock2 className="mx-auto size-8 text-ink-3" />
          <h1 className="mt-4 text-xl font-semibold">This link is no longer active</h1>
          <p className="mt-2 text-ink-2">It may have expired, reached its view limit, or been withdrawn. Contact your investor relations contact at Durr &amp; Zircon Consortium for a new one.</p>
        </div>
      </Shell>
    );
  }

  // Count this view and tell the owner (on the first view only).
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  await asSystem(async (tx) => {
    await tx`update data_room_grants set views = views + 1, last_viewed_at = now() where id = ${grant.id}`;
    await tx`insert into lead_activities (lead_id, type, body) values (${grant.leadId}, 'data_room', ${`Opened "${grant.title}" (view ${grant.views + 1} of ${grant.maxViews}).`})`;
    await audit(tx, { ...SYSTEM, label: `Data room: ${grant.leadName}`, ip }, "dataroom.viewed", "document", grant.documentId, { grantId: grant.id, view: grant.views + 1 });
    if (grant.views === 0 && grant.ownerId) {
      await notify(tx, grant.ownerId, {
        kind: "dataroom.opened",
        title: `${grant.entity ?? grant.leadName} opened ${grant.title}`,
        body: "A good moment to follow up.",
        link: `/leads/${grant.leadId}`,
        dedupe: grant.id,
        channels: ["in_app", "whatsapp"],
      });
    }
  });

  const file = `/dr/${token}/file`;
  return (
    <Shell>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-ink-3">Prepared for {grant.entity ? `${grant.leadName}, ${grant.entity}` : grant.leadName}</p>
          <h1 className="text-xl font-semibold">{grant.title}</h1>
          {grant.message && <p className="mt-1 text-ink-2">&ldquo;{grant.message}&rdquo;{grant.sharedBy ? ` — ${grant.sharedBy}` : ""}</p>}
        </div>
        <p className="text-sm text-ink-3">
          View {grant.views + 1} of {grant.maxViews} · available until {formatDate(grant.expiresAt, true)}
        </p>
      </div>
      <div className="relative overflow-hidden rounded-xl border border-line bg-surface">
        {grant.mime === "application/pdf" ? (
          <iframe src={`${file}#toolbar=0`} title={grant.title} className="h-[78vh] w-full" />
        ) : grant.mime.startsWith("image/") ? (
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={file} alt={grant.title} className="mx-auto max-h-[78vh] select-none" draggable={false} />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <p className="-rotate-[28deg] text-center text-2xl font-bold text-accent/20">
                Confidential · {grant.entity ?? grant.leadName}
              </p>
            </div>
          </div>
        ) : (
          <p className="p-6 text-ink-2">This file type can only be shared by email. Please contact us.</p>
        )}
      </div>
      <p className="mt-4 flex items-center gap-2 text-xs text-ink-3">
        <ShieldCheck className="size-4" /> Confidential. Shared under the terms agreed with Durr &amp; Zircon Consortium. Views are logged.
      </p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <Mark />
          <span className="text-sm font-semibold">Durr &amp; Zircon Consortium</span>
          <span className="text-sm text-ink-3">· Investor data room</span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
