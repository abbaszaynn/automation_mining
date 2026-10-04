"use client";

import { useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Field, Input, Select } from "@/components/ui/primitives";
import { ROLES, ROLE_HINT, ROLE_LABEL, type Role } from "@/lib/permissions";
import { createUserAction, updateUserAction } from "../actions";

type U = {
  id: string;
  name: string;
  email: string;
  title: string | null;
  phone: string | null;
  role: Role;
  departmentId: string | null;
  allCompanies: boolean;
  companyIds: string[];
  digestHour: number | null;
};

export function UserForm({ user, companies, departments }: { user?: U; companies: { id: string; name: string }[]; departments: { id: string; name: string }[] }) {
  const [all, setAll] = useState(user?.allCompanies ?? false);
  const [role, setRole] = useState<Role>(user?.role ?? "staff");
  const [password, setPassword] = useState<string | null>(null);

  if (password) {
    return (
      <div className="rounded-xl border border-warn/30 bg-warn-soft p-4">
        <p className="font-medium">One-time password</p>
        <p className="mt-1 text-sm text-ink-2">Hand this over in person or by phone, never by email. It works once; they choose their own password and set up 2FA when they sign in.</p>
        <code className="mt-3 block rounded-lg bg-surface px-3 py-2 font-mono text-md">{password}</code>
        <div className="mt-3">
          <CopyButton text={password} label="Copy" />
        </div>
      </div>
    );
  }

  return (
    <ActionForm action={user ? updateUserAction : createUserAction} onSuccess={(d) => d && "password" in (d as object) && setPassword((d as { password: string }).password)} className="flex flex-col gap-4">
      {user && <input suppressHydrationWarning type="hidden" name="id" value={user.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" htmlFor="name">
          <Input id="name" name="name" defaultValue={user?.name} required />
        </Field>
        <Field label="Work email" htmlFor="email">
          <Input id="email" name="email" type="email" defaultValue={user?.email} required disabled={!!user} />
        </Field>
        <Field label="Job title" htmlFor="title">
          <Input id="title" name="title" defaultValue={user?.title ?? ""} />
        </Field>
        <Field label="Mobile (WhatsApp)" htmlFor="phone" hint="International format, e.g. +92 3xx xxxxxxx">
          <Input id="phone" name="phone" defaultValue={user?.phone ?? ""} />
        </Field>
        <Field label="Role" htmlFor="role" hint={ROLE_HINT[role]}>
          <Select id="role" name="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Department" htmlFor="departmentId">
          <Select id="departmentId" name="departmentId" defaultValue={user?.departmentId ?? ""}>
            <option value="">None</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Daily brief at" htmlFor="digestHour" hint="Pakistan time. Leave empty for none.">
          <Select id="digestHour" name="digestHour" defaultValue={user?.digestHour ?? ""}>
            <option value="">No daily brief</option>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <fieldset className="rounded-lg border border-line p-3">
        <legend className="px-1 text-sm font-medium">Company access</legend>
        <label className="flex items-center gap-2 text-sm">
          <input suppressHydrationWarning type="checkbox" name="allCompanies" checked={all} onChange={(e) => setAll(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          All group companies
        </label>
        {!all && (
          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {companies.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input suppressHydrationWarning type="checkbox" name="companyIds" value={c.id} defaultChecked={user?.companyIds.includes(c.id)} className="size-4 accent-[var(--accent)]" />
                {c.name}
              </label>
            ))}
          </div>
        )}
        <p className="mt-2 text-xs text-ink-3">Enforced by the database: records of other companies are invisible to this person.</p>
      </fieldset>
      <div>
        <SubmitButton>{user ? "Save changes" : "Create account"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
