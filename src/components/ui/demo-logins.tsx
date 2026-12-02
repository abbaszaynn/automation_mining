"use client";

import { ArrowRight } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import type { ActionResult } from "@/lib/action";

export type DemoAccount = { email: string; name: string; role: string; sees: string };

/** Public demo: one click signs in as a sample role. The shared password is shown too. */
export function DemoLogins({ action, accounts, password }: { action: (fd: FormData) => Promise<ActionResult>; accounts: DemoAccount[]; password: string }) {
  return (
    <section className="mt-10 w-full max-w-sm rounded-2xl border border-line bg-surface p-4" aria-labelledby="demo-title">
      <h3 id="demo-title" className="text-sm font-semibold text-ink">
        Try the live demo
      </h3>
      <p className="mt-1 text-xs text-ink-3">
        Pick a role to sign in. Or type any email below with the password <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-ink">{password}</code>.
        Changes are wiped every night.
      </p>
      <ul className="mt-3 flex flex-col gap-1.5">
        {accounts.map((a) => (
          <li key={a.email}>
            <ActionForm action={action} inlineError>
              <input suppressHydrationWarning type="hidden" name="email" value={a.email} />
              <input suppressHydrationWarning type="hidden" name="password" value={password} />
              <SubmitButton variant="secondary" pendingLabel="Signing in…" className="h-auto w-full justify-between rounded-xl px-3 py-2 text-left">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">
                    {a.name} <span className="font-normal text-ink-3">· {a.role}</span>
                  </span>
                  <span className="block truncate text-2xs font-normal text-ink-3">
                    {a.email} · {a.sees}
                  </span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-ink-3" />
              </SubmitButton>
            </ActionForm>
          </li>
        ))}
      </ul>
    </section>
  );
}
