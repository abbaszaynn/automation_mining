"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CopyButton } from "@/components/copy-button";
import { Dialog } from "@/components/ui/client";
import { Button } from "@/components/ui/primitives";
import { resetAccess } from "../actions";

export function ResetButtons({ id, name }: { id: string; name: string }) {
  const [password, setPassword] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (what: "password" | "2fa") => {
    if (!confirm(what === "password" ? `Reset ${name}'s password? They will be signed out.` : `Reset ${name}'s two-factor sign-in? They will set it up again.`)) return;
    const fd = new FormData();
    fd.set("id", id);
    fd.set("what", what);
    start(async () => {
      const r = await resetAccess(fd);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Done");
      if (r.data?.password) setPassword(r.data.password);
    });
  };
  return (
    <>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => run("password")}>
        Reset password
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => run("2fa")}>
        Reset 2FA
      </Button>
      <Dialog title={`One-time password for ${name}`} open={!!password} onOpenChange={(o) => !o && setPassword(null)}>
        <p className="text-sm text-ink-2">Give this to them in person or by phone. It works once.</p>
        <code className="mt-3 block rounded-lg bg-sunk px-3 py-2 font-mono text-md">{password}</code>
        <div className="mt-3">{password && <CopyButton text={password} label="Copy" />}</div>
      </Dialog>
    </>
  );
}
