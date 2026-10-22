"use client";

import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { LICENCE_STAGES } from "@/lib/licensing";
import { updateLeaseStage } from "../actions";

/** Record progress: which step the mine is on now, what happens next and by when. */
export function StageForm({ id, stage, nextStep, nextStepDue }: { id: string; stage: string | null; nextStep: string | null; nextStepDue: string | null }) {
  return (
    <ActionForm action={updateLeaseStage} className="flex flex-col gap-3">
      <input suppressHydrationWarning type="hidden" name="id" value={id} />
      <Field label="Current step" htmlFor="stage">
        <Select id="stage" name="stage" defaultValue={stage ?? "documents"}>
          {LICENCE_STAGES.map((s, i) => (
            <option key={s.key} value={s.key}>
              {i + 1}. {s.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Next step" htmlFor="nextStep">
        <Textarea id="nextStep" name="nextStep" defaultValue={nextStep ?? ""} className="min-h-16" placeholder="e.g. Get the NOC from EPA Skardu" />
      </Field>
      <Field label="Deadline" htmlFor="nextStepDue" hint="Leave empty if there is no date yet.">
        <Input id="nextStepDue" name="nextStepDue" type="date" defaultValue={nextStepDue ?? ""} />
      </Field>
      <Field label="What happened" htmlFor="note" hint="Goes into the history, e.g. “Committee approved on 18 Oct”.">
        <Input id="note" name="note" />
      </Field>
      <SubmitButton pendingLabel="Saving…">Save progress</SubmitButton>
    </ActionForm>
  );
}
