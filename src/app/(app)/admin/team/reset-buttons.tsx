"use client";

import { KeyRound, MoreHorizontal, ShieldOff, UserCheck, UserX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CopyButton } from "@/components/copy-button";
import { Dialog, DropdownMenu, MenuItem, MenuSeparator } from "@/components/ui/client";
import { Button } from "@/components/ui/primitives";
import { resetAccess, setUserStatus } from "../actions";

/** The rarely used account actions, kept behind one "⋯" button per person. */
export function ResetButtons({ id, name, status }: { id: string; name: string; status: string }) {
  const [password, setPassword] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const toggle = () => {
    const disable = status === "active";
    if (disable && !confirm(`Remove ${name}'s access now? They are signed out everywhere.`)) return;
    const fd = new FormData();
    fd.set("id", id);
    fd.set("status", disable ? "disabled" : "active");
    start(async () => {
      const r = await setUserStatus(fd);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Done");
      router.refresh();
    });
  };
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
      <DropdownMenu
        trigger={
          <Button size="sm" variant="ghost" disabled={pending} aria-label={`More actions for ${name}`} className="w-8 px-0">
            <MoreHorizontal />
          </Button>
        }
      >
        <MenuItem onSelect={() => run("password")}>
          <KeyRound /> Reset password
        </MenuItem>
        <MenuItem onSelect={() => run("2fa")}>
          <ShieldOff /> Reset two-factor
        </MenuItem>
        <MenuSeparator />
        {status === "active" ? (
          <MenuItem danger onSelect={toggle}>
            <UserX /> Disable access
          </MenuItem>
        ) : (
          <MenuItem onSelect={toggle}>
            <UserCheck /> Enable access
          </MenuItem>
        )}
      </DropdownMenu>
      <Dialog title={`One-time password for ${name}`} open={!!password} onOpenChange={(o) => !o && setPassword(null)}>
        <p className="text-sm text-ink-2">Give this to them in person or by phone. It works once.</p>
        <code className="mt-3 block rounded-lg bg-sunk px-3 py-2 font-mono text-md">{password}</code>
        <div className="mt-3">{password && <CopyButton text={password} label="Copy" />}</div>
      </Dialog>
    </>
  );
}
