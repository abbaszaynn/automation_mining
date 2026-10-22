"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { ENTRY_TYPES, pkr } from "@/lib/projects";
import { addProjectEntry } from "../actions";

const GROUPS: [string, string][] = [
  ["cost", "Costs"],
  ["production", "Mineral"],
  ["money", "Payments"],
  ["note", "Notes"],
];

/** Pakistan date today, as YYYY-MM-DD. */
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());

/** One form for every kind of entry: picking the type shows only the fields it needs. */
export function EntryForm({ projectId, minerals }: { projectId: string; minerals: string[] }) {
  const [category, setCategory] = useState("labour");
  const [round, setRound] = useState(0); // remounts the fields after each save, keeping the chosen type
  const [qty, setQty] = useState("");
  const [rate, setRate] = useState("");
  const t = ENTRY_TYPES[category];
  const computed = t.rate && qty && rate ? Number(qty) * Number(rate) : null;

  return (
    <ActionForm
      key={round}
      action={addProjectEntry}
      onSuccess={() => {
        setRound((r) => r + 1);
        setQty("");
        setRate("");
      }}
      className="flex flex-col gap-3"
    >
      <input suppressHydrationWarning type="hidden" name="projectId" value={projectId} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="What" htmlFor="category">
          <Select id="category" name="category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {GROUPS.map(([g, label]) => (
              <optgroup key={g} label={label}>
                {Object.entries(ENTRY_TYPES)
                  .filter(([, x]) => x.group === g)
                  .map(([k, x]) => (
                    <option key={k} value={k}>
                      {x.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field label="Date" htmlFor="entryDate">
          <Input id="entryDate" name="entryDate" type="date" defaultValue={today()} max={today()} required />
        </Field>
      </div>
      <p className="-mt-1 text-xs text-ink-3">{t.hint}</p>

      {t.mineral && (
        <Field label="Mineral" htmlFor="mineral">
          <Input id="mineral" name="mineral" list="project-minerals" placeholder="e.g. Nephrite jade" required />
          <datalist id="project-minerals">
            {minerals.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </Field>
      )}

      {t.qty && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={t.qty} htmlFor="quantity">
            <Input id="quantity" name="quantity" type="number" min="0" step="any" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} required />
          </Field>
          {t.units && t.units.length > 1 ? (
            <Field label="Unit" htmlFor="unit">
              <Select id="unit" name="unit" defaultValue={t.units[0]}>
                {t.units.map((u) => (
                  <option key={u} value={u}>
                    {u === "ton" ? "tonnes" : u}
                  </option>
                ))}
              </Select>
            </Field>
          ) : t.rate ? (
            <Field label={t.rate} htmlFor="rate">
              <Input id="rate" name="rate" type="number" min="0" step="any" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} required />
            </Field>
          ) : (
            <span />
          )}
        </div>
      )}
      {t.rate && t.units && t.units.length > 1 && (
        <Field label={t.rate} htmlFor="rate">
          <Input id="rate" name="rate" type="number" min="0" step="any" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} required />
        </Field>
      )}
      {computed !== null && (
        <p className="rounded-lg bg-sunk px-3 py-2 text-sm text-ink-2">
          Cost: <strong className="tabular text-ink">{pkr(computed)}</strong>
        </p>
      )}

      {t.amount && (
        <Field label={t.amount} htmlFor="amount">
          <Input id="amount" name="amount" type="number" min="0" step="any" inputMode="decimal" required={!t.amount.includes("optional")} />
        </Field>
      )}
      {t.party && (
        <Field label={t.party} htmlFor="party">
          <Input id="party" name="party" />
        </Field>
      )}
      <Field label={t.group === "note" ? "Note" : "Details (optional)"} htmlFor="description">
        <Textarea id="description" name="description" className="min-h-16" required={t.group === "note"} />
      </Field>
      <SubmitButton pendingLabel="Saving…">Save entry</SubmitButton>
    </ActionForm>
  );
}
