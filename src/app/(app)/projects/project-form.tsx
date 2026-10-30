"use client";

import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { PROJECT_STATUS } from "@/lib/projects";
import { saveProject } from "./actions";

type Opt = { id: string; name: string };
type Project = {
  id: string; name: string; companyId: string; leaseId: string | null; status: string; directorId: string | null;
  startedOn: string | Date | null; budget: string | number | null; description: string | null; zirconixProjectId?: string | null;
};

const iso = (d: string | Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");

export function ProjectForm({
  project,
  companies,
  leases,
  users,
  zirconixProjects,
}: {
  project?: Project;
  companies: Opt[];
  leases: Opt[];
  users: Opt[];
  /** Projects in Zirconix; null when Zirconix isn't connected. */
  zirconixProjects?: { projectId: string; name: string }[] | null;
}) {
  return (
    <ActionForm action={saveProject} redirectTo={project ? undefined : "/projects/{id}"} className="grid gap-4 sm:grid-cols-2">
      {project && <input suppressHydrationWarning type="hidden" name="id" value={project.id} />}
      <Field label="Project name" htmlFor="name" className="sm:col-span-2">
        <Input id="name" name="name" defaultValue={project?.name} placeholder="e.g. Project Hilal Abad" required />
      </Field>
      <Field label="Company" htmlFor="companyId">
        <Select id="companyId" name="companyId" defaultValue={project?.companyId ?? ""} required>
          <option value="">Choose…</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
      </Field>
      <Field label="Mine" htmlFor="leaseId">
        <Select id="leaseId" name="leaseId" defaultValue={project?.leaseId ?? ""}>
          <option value="">None</option>
          {leases.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </Select>
      </Field>
      <Field label="Project director" htmlFor="directorId">
        <Select id="directorId" name="directorId" defaultValue={project?.directorId ?? ""}>
          <option value="">Not assigned</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </Select>
      </Field>
      <Field label="Status" htmlFor="status">
        <Select id="status" name="status" defaultValue={project?.status ?? "planning"}>
          {Object.entries(PROJECT_STATUS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
      </Field>
      <Field label="Start date" htmlFor="startedOn">
        <Input id="startedOn" name="startedOn" type="date" defaultValue={iso(project?.startedOn ?? null)} />
      </Field>
      <Field label="Budget (PKR, optional)" htmlFor="budget">
        <Input id="budget" name="budget" type="number" min="0" step="any" defaultValue={project?.budget ?? ""} />
      </Field>
      {zirconixProjects && (
        <Field label="Project in Zirconix" htmlFor="zirconixProjectId" hint="Where its investor money and spending are recorded.">
          <Select id="zirconixProjectId" name="zirconixProjectId" defaultValue={project?.zirconixProjectId ?? ""}>
            <option value="">Not linked</option>
            {zirconixProjects.map((z) => (
              <option key={z.projectId} value={z.projectId}>{z.name}</option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="About the project" htmlFor="description" className="sm:col-span-2">
        <Textarea id="description" name="description" defaultValue={project?.description ?? ""} className="min-h-20" />
      </Field>
      <div className="sm:col-span-2">
        <SubmitButton pendingLabel="Saving…">{project ? "Save changes" : "Create project"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
