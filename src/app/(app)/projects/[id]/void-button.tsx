"use client";

import { Ban } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/client";
import { Button, Field, Input } from "@/components/ui/primitives";
import { voidProjectEntry } from "../actions";

/**
 * Void a wrong entry. It stays in the ledger, struck through, with the reason.
 * The action is called directly (not through ActionForm) because this button
 * disappears once the entry is voided, and the confirmation must still show.
 */
export function VoidButton({ id, label }: { id: number; label: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Dialog
      title="Void this entry?"
      description={`${label}. It stays in the ledger, struck through, and is left out of the totals. This cannot be undone; record a corrected entry instead.`}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button type="button" className="rounded p-1 text-ink-3 hover:bg-surface-2 hover:text-danger" aria-label="Void entry" title="Void entry">
          <Ban className="size-3.5" />
        </button>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const r = await voidProjectEntry(fd);
            if (!r.ok) return void toast.error(r.error);
            toast.success(r.message ?? "Entry voided.");
            setOpen(false);
            router.refresh();
          });
        }}
      >
        <input suppressHydrationWarning type="hidden" name="id" value={id} />
        <Field label="Reason" htmlFor={`reason-${id}`}>
          <Input id={`reason-${id}`} name="reason" placeholder="e.g. Entered twice; wrong rate" required autoFocus />
        </Field>
        <Button type="submit" variant="danger" disabled={pending}>
          {pending ? "Voiding…" : "Void entry"}
        </Button>
      </form>
    </Dialog>
  );
}
