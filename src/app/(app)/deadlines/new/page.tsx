import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Field, Input, PageHeader, Panel, Select, Textarea } from "@/components/ui/primitives";
import { ymd } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { lookups } from "@/server/queries/lookups";
import { TASK_KIND_LABEL } from "@/server/services/tasks";
import { createTaskAction } from "../actions";

export const metadata = { title: "New task" };

export default async function NewTaskPage({ searchParams }: { searchParams: Promise<{ lease?: string; letter?: string }> }) {
  const { ctx } = await requireUser("tasks.manage");
  const sp = await searchParams;
  const { users, companies, departments } = await withCtx(ctx, (tx) => lookups(tx));

  return (
    <>
      <PageHeader back={{ href: "/deadlines", label: "Deadlines" }} title="New task" description="Anything with a deadline and an owner. The owner is notified at once and reminded before it is due." />
      <Panel className="max-w-3xl">
        <ActionForm action={createTaskAction} redirectTo="/deadlines/{id}" className="grid gap-4 sm:grid-cols-2">
          {sp.lease && <input suppressHydrationWarning type="hidden" name="leaseId" value={sp.lease} />}
          {sp.letter && <input suppressHydrationWarning type="hidden" name="correspondenceId" value={sp.letter} />}
          <Field label="What needs to happen" htmlFor="title" className="sm:col-span-2">
            <Input id="title" name="title" required placeholder="e.g. Submit production return to the Mines Department" />
          </Field>
          <Field label="Details" htmlFor="description" className="sm:col-span-2">
            <Textarea id="description" name="description" placeholder="Documents to carry, who to see, reference numbers…" />
          </Field>
          <Field label="Owner" htmlFor="ownerId">
            <Select id="ownerId" name="ownerId" required defaultValue="">
              <option value="" disabled>
                Choose a person
              </option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.title ? ` — ${u.title}` : ""}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-[1fr_7rem] gap-2">
            <Field label="Due date" htmlFor="dueDate">
              <Input id="dueDate" name="dueDate" type="date" required min={ymd(new Date())} />
            </Field>
            <Field label="Time" htmlFor="dueTime">
              <Input id="dueTime" name="dueTime" type="time" defaultValue="17:00" />
            </Field>
          </div>
          <Field label="Type" htmlFor="kind">
            <Select id="kind" name="kind" defaultValue="action">
              {Object.entries(TASK_KIND_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority" htmlFor="priority">
            <Select id="priority" name="priority" defaultValue="normal">
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="critical">Critical — legal or licence risk</option>
            </Select>
          </Field>
          <Field label="Company" htmlFor="companyId">
            <Select id="companyId" name="companyId" defaultValue="">
              <option value="">Group-wide</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Department" htmlFor="departmentId" hint="Its head receives the first escalation if the deadline is missed.">
            <Select id="departmentId" name="departmentId" defaultValue="">
              <option value="">None</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input suppressHydrationWarning type="checkbox" name="requiresProof" defaultChecked className="size-4 accent-[var(--accent)]" />
            Require proof (a file) to close this task
          </label>
          <div className="sm:col-span-2">
            <SubmitButton pendingLabel="Creating…">Create and assign</SubmitButton>
          </div>
        </ActionForm>
      </Panel>
    </>
  );
}
