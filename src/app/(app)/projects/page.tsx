import { HardHat, Plus } from "lucide-react";
import Link from "next/link";
import { Dialog } from "@/components/ui/client";
import { Badge, Button, EmptyState, PageHeader } from "@/components/ui/primitives";
import { can } from "@/lib/permissions";
import { formatWeight, PROJECT_STATUS, pkr } from "@/lib/projects";
import { formatDate } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { EMPTY_TOTALS, projectTotals } from "@/server/queries/projects";
import { ProjectForm } from "./project-form";

export const metadata = { title: "Projects" };

export default async function ProjectsPage() {
  const { session, ctx } = await requireUser("projects.view");
  const manage = can(session.user.role, "projects.manage");
  const data = await withCtx(ctx, async (tx) => {
    const projects = await tx`
      select p.id, p.name, p.status, p.started_on, c.name as company_name, l.name as lease_name, u.name as director_name
      from projects p join companies c on c.id = p.company_id
      left join leases l on l.id = p.lease_id left join users u on u.id = p.director_id
      order by p.status = 'closed', p.created_at`;
    const totals = await projectTotals(tx, projects.map((p) => p.id as string));
    const companies = manage ? await tx<{ id: string; name: string }[]>`select id, name from companies order by name` : [];
    const leases = manage ? await tx<{ id: string; name: string }[]>`select id, name from leases order by name` : [];
    const users = manage ? await tx<{ id: string; name: string }[]>`select id, name from users where status = 'active' order by name` : [];
    return { projects, totals, companies, leases, users };
  });

  return (
    <>
      <PageHeader
        title="Projects"
        description="Site work and its accounts: labour, machinery, fuel, transport, mineral and money."
        actions={
          manage && (
            <Dialog title="New project" wide trigger={<Button variant="primary"><Plus /> New project</Button>}>
              <ProjectForm companies={data.companies} leases={data.leases} users={data.users} />
            </Dialog>
          )
        }
      />
      {data.projects.length === 0 ? (
        <EmptyState icon={<HardHat />} title="No projects yet" className="rounded-xl border border-line bg-surface" />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {data.projects.map((p) => {
            const t = data.totals.get(p.id) ?? EMPTY_TOTALS;
            return (
              <li key={p.id}>
                <Link href={`/projects/${p.id}`} className="block rounded-xl border border-line bg-surface p-5 transition-colors hover:border-line-strong hover:bg-sunk">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block text-lg font-semibold text-ink">{p.name}</span>
                      <span className="block text-sm text-ink-3">
                        {[p.leaseName ?? p.companyName, p.directorName && `Director: ${p.directorName}`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <Badge tone={p.status === "active" ? "ok" : p.status === "paused" ? "warn" : "neutral"}>{PROJECT_STATUS[p.status]}</Badge>
                  </span>
                  <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                    <div><dt className="text-xs text-ink-3">Spent</dt><dd className="tabular font-medium text-ink">{pkr(t.spent)}</dd></div>
                    <div><dt className="text-xs text-ink-3">Extracted</dt><dd className="tabular font-medium text-ink">{formatWeight(t.extractedKg)}</dd></div>
                    <div><dt className="text-xs text-ink-3">Dispatched</dt><dd className="tabular font-medium text-ink">{formatWeight(t.dispatchedKg)}</dd></div>
                  </dl>
                  <span className="mt-3 block text-xs text-ink-3">{t.lastEntry ? `Last entry ${formatDate(t.lastEntry)}` : p.startedOn ? `Starts ${formatDate(p.startedOn, true)}` : "No entries yet"}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
