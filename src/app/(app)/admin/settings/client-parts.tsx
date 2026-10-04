"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Button, Input, Select } from "@/components/ui/primitives";
import { createApiKeyAction, saveCalendar } from "../actions";

type Item = { key: string; title: string; month: number; day: number; leadDays: number };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function CalendarEditor({ items }: { items: Item[] }) {
  const [rows, setRows] = useState(items);
  return (
    <ActionForm action={saveCalendar} className="flex flex-col gap-3">
      <input suppressHydrationWarning type="hidden" name="count" value={rows.length} />
      <div className="hidden grid-cols-[1fr_6rem_5rem_7rem_2.25rem] gap-2 px-1 text-2xs font-semibold uppercase tracking-wide text-ink-3 sm:grid">
        <span>Filing (created for every company)</span>
        <span>Month</span>
        <span>Day</span>
        <span>Days ahead</span>
        <span />
      </div>
      {rows.map((r, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_6rem_5rem_7rem_2.25rem]">
          <input suppressHydrationWarning type="hidden" name={`c${i}_key`} value={r.key} />
          <Input name={`c${i}_title`} defaultValue={r.title} aria-label="Filing" required />
          <Select name={`c${i}_month`} defaultValue={r.month} aria-label="Month">
            {MONTHS.map((m, j) => (
              <option key={m} value={j + 1}>
                {m}
              </option>
            ))}
          </Select>
          <Input name={`c${i}_day`} type="number" min={1} max={31} defaultValue={r.day} aria-label="Day" />
          <Input name={`c${i}_lead`} type="number" min={1} max={180} defaultValue={r.leadDays} aria-label="Days ahead to create the task" />
          <Button type="button" variant="ghost" className="px-0" aria-label="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="quiet" onClick={() => setRows([...rows, { key: "", title: "", month: 1, day: 1, leadDays: 30 }])}>
          <Plus /> Add filing
        </Button>
        <SubmitButton size="sm" className="ml-auto">
          Save calendar
        </SubmitButton>
      </div>
    </ActionForm>
  );
}

export function NewApiKey() {
  const [key, setKey] = useState<string | null>(null);
  if (key)
    return (
      <div className="rounded-lg border border-warn/30 bg-warn-soft p-3">
        <p className="text-sm font-medium">Copy this key now. It is stored hashed and can't be shown again.</p>
        <code className="mt-2 block break-all rounded bg-surface px-2 py-1.5 font-mono text-xs">{key}</code>
        <div className="mt-2">
          <CopyButton text={key} label="Copy key" />
        </div>
      </div>
    );
  return (
    <ActionForm action={createApiKeyAction} onSuccess={(d) => d && setKey(d.key)} className="flex flex-col gap-2">
      <Input name="name" placeholder="Name, e.g. gbmines.com production" required aria-label="Key name" />
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input suppressHydrationWarning type="checkbox" name="scopes" value="leads:write" defaultChecked className="size-4 accent-[var(--accent)]" /> Send leads
        </label>
        <label className="flex items-center gap-2">
          <input suppressHydrationWarning type="checkbox" name="scopes" value="content:read" defaultChecked className="size-4 accent-[var(--accent)]" /> Read published content
        </label>
      </div>
      <SubmitButton variant="secondary" size="sm">
        Create key
      </SubmitButton>
    </ActionForm>
  );
}
