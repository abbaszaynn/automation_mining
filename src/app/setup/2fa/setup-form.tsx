"use client";

import { Copy, Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Button, Input } from "@/components/ui/primitives";
import { confirmTotpSetup, finishTotpSetup } from "@/server/auth/actions";

export function TotpSetupForm({ secret }: { secret: string }) {
  const [codes, setCodes] = useState<string[] | null>(null);

  if (codes) {
    const text = `Durr & Zircon Ops recovery codes\nEach works once.\n\n${codes.join("\n")}\n`;
    return (
      <div className="mt-3 rounded-xl border border-warn/30 bg-warn-soft p-4">
        <p className="font-medium text-ink">Save your recovery codes</p>
        <p className="mt-1 text-xs text-ink-2">
          If you lose your phone, each of these opens your account once. Keep them somewhere safe and offline. They will not
          be shown again.
        </p>
        <ul className="mt-3 grid grid-cols-2 gap-1.5 font-mono text-sm text-ink">
          {codes.map((c) => (
            <li key={c} className="rounded bg-surface px-2 py-1 text-center">
              {c}
            </li>
          ))}
        </ul>
        <div className="mt-3 flex gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => navigator.clipboard.writeText(text).then(() => toast.success("Copied"))}
          >
            <Copy /> Copy
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
              a.download = "dz-ops-recovery-codes.txt";
              a.click();
            }}
          >
            <Download /> Download
          </Button>
        </div>
        <form action={finishTotpSetup} className="mt-4">
          <SubmitButton className="w-full">I&apos;ve saved them, continue</SubmitButton>
        </form>
      </div>
    );
  }

  return (
    <ActionForm action={confirmTotpSetup} refresh={false} onSuccess={(d) => d && setCodes(d.codes)} className="mt-3 flex gap-2">
      <input suppressHydrationWarning type="hidden" name="secret" value={secret} />
      <Input
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="123456"
        maxLength={7}
        required
        aria-label="6-digit code"
        className="h-10 font-mono tracking-[0.25em]"
      />
      <SubmitButton className="h-10" pendingLabel="Checking…">
        Turn on
      </SubmitButton>
    </ActionForm>
  );
}
