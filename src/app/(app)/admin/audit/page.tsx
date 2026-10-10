import { Download, ShieldAlert, ShieldCheck } from "lucide-react";
import { FilterForm } from "@/components/filter-form";
import Link from "next/link";
import { ButtonLink, Input, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";

export const metadata = { title: "Audit trail" };

const LINK: Record<string, string> = {
  task: "/deadlines/",
  lead: "/leads/",
  document: "/vault/",
  correspondence: "/correspondence/",
  lease: "/leases/",
};

type SP = { q?: string; area?: string; who?: string; page?: string };

export default async function AuditPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { ctx } = await requireUser("audit.view");
  const sp = await searchParams;
  const page = Math.max(0, Number(sp.page ?? 0) || 0);
  const like = sp.q ? `%${sp.q.replace(/[%_\\]/g, (m) => "\\" + m)}%` : null;

  const { rows, broken, total, people } = await withCtx(ctx, async (tx) => ({
    rows: await tx`
      select id, at, actor_label, action, entity, entity_id, ip, details from audit_log
      where true
        ${sp.area ? tx`and action like ${sp.area + ".%"}` : tx``}
        ${sp.who ? tx`and actor_label like ${sp.who + "%"}` : tx``}
        ${like ? tx`and (action ilike ${like} or actor_label ilike ${like} or details::text ilike ${like} or entity_id ilike ${like})` : tx``}
      order by id desc limit 100 offset ${page * 100}`,
    broken: (await tx`select audit_verify() as id`)[0].id as string | null,
    total: (await tx`select count(*)::int as n from audit_log`)[0].n as number,
    people: await tx`select distinct split_part(actor_label, ' (', 1) as name from audit_log order by 1 limit 100`,
  }));

  return (
    <>
      <PageHeader
        title="Audit trail"
        description="Who viewed, changed, approved or exported what, and when. Each entry is chained to the one before it with SHA-256, so any edit or deletion of history is detected."
        actions={
          <ButtonLink href="/admin/audit/export" prefetch={false}>
            <Download /> Export CSV
          </ButtonLink>
        }
      />
      <Panel className="mb-5">
        {broken ? (
          <p className="flex items-center gap-2 font-medium text-danger">
            <ShieldAlert className="size-5" /> Integrity check FAILED at entry #{broken}. History has been altered outside the application. Escalate to the CEO now.
          </p>
        ) : (
          <p className="flex items-center gap-2 text-ink-2">
            <ShieldCheck className="size-5 text-ok" /> <span><strong className="text-ink">Chain intact.</strong> All {total.toLocaleString()} entries verified just now.</span>
          </p>
        )}
      </Panel>
      <FilterForm action="/admin/audit" className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-row">
        <Input type="search" name="q" defaultValue={sp.q} placeholder="Search actions, people, references…" className="col-span-2 flex-1" />
        <Select name="area" defaultValue={sp.area ?? ""} className="sm:w-44" aria-label="Area">
          <option value="">All areas</option>
          {["auth", "task", "letter", "lead", "dataroom", "document", "lease", "cms", "user", "approval", "settings", "export"].map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </Select>
        <Select name="who" defaultValue={sp.who ?? ""} className="sm:w-48" aria-label="Person">
          <option value="">Anyone</option>
          {people.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </Select>
        <button className="sr-only">Apply filters</button>
      </FilterForm>
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-sunk text-left text-2xs uppercase tracking-wide text-ink-3">
              <tr>
                <th className="px-4 py-2 font-semibold">#</th>
                <th className="px-3 py-2 font-semibold">When (PKT)</th>
                <th className="px-3 py-2 font-semibold">Who</th>
                <th className="px-3 py-2 font-semibold">Action</th>
                <th className="px-3 py-2 font-semibold">Record</th>
                <th className="px-4 py-2 font-semibold">IP</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line align-top">
                  <td className="tabular px-4 py-2 font-mono text-xs text-ink-3">{r.id}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-ink-2">{formatDateTime(r.at)}</td>
                  <td className="px-3 py-2">{r.actorLabel}</td>
                  <td className="px-3 py-2">
                    <code className="font-mono text-xs text-ink">{r.action}</code>
                    {Object.keys(r.details ?? {}).length > 0 && (
                      <details className="mt-0.5">
                        <summary className="cursor-pointer text-xs text-ink-3">details</summary>
                        <pre className="mt-1 max-w-md overflow-x-auto whitespace-pre-wrap rounded bg-sunk p-2 font-mono text-2xs text-ink-2">{JSON.stringify(r.details, null, 1)}</pre>
                      </details>
                    )}
                  </td>
                  <td className="px-3 py-2 text-ink-2">
                    {r.entityId && LINK[r.entity] ? (
                      <Link href={`${LINK[r.entity]}${r.entityId}`} className="text-accent-ink hover:underline">
                        {r.entity}
                      </Link>
                    ) : (
                      r.entity
                    )}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-ink-3">{r.ip ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="mt-4 flex justify-between text-sm">
        {page > 0 ? <Link href={`/admin/audit?${new URLSearchParams({ ...sp, page: String(page - 1) } as Record<string, string>)}`} className="text-accent-ink hover:underline">← Newer</Link> : <span />}
        {rows.length === 100 && <Link href={`/admin/audit?${new URLSearchParams({ ...sp, page: String(page + 1) } as Record<string, string>)}`} className="text-accent-ink hover:underline">Older →</Link>}
      </div>
    </>
  );
}
