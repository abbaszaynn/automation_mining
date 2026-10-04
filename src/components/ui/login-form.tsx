"use client";

import { Lock, Mail } from "lucide-react";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import type { ActionResult } from "@/lib/action";

/*
 * 21st.dev "login form" (@prebuiltui), wired to the real sign-in action.
 * Google sign-in and "Sign up" are omitted on purpose: accounts are issued
 * by an administrator and protected by two-factor. Colours follow the theme
 * tokens, so it works in both the black and white themes.
 */
export default function LoginForm({ action, next }: { action: (fd: FormData) => Promise<ActionResult>; next?: string }) {
  const [hint, setHint] = useState(false);
  const field =
    "flex h-12 w-full items-center gap-2 overflow-hidden rounded-full border border-line-strong bg-transparent pl-6 transition-colors focus-within:border-ink-3";
  const input = "h-full w-full bg-transparent pr-4 text-sm text-ink outline-none placeholder:text-ink-3";

  return (
    <ActionForm action={action} className="flex w-80 flex-col items-center justify-center md:w-96">
      <input suppressHydrationWarning type="hidden" name="next" value={next ?? ""} />
      <h2 className="text-4xl font-medium text-ink">Sign in</h2>
      <p className="mt-3 text-center text-sm text-ink-3">Welcome back! Please sign in to continue</p>

      <div className={`${field} mt-10`}>
        <Mail className="size-4 shrink-0 text-ink-3" aria-hidden />
        <input suppressHydrationWarning name="email" type="email" placeholder="Work email" autoComplete="username" required autoFocus className={input} aria-label="Work email" />
      </div>
      <div className={`${field} mt-6`}>
        <Lock className="size-4 shrink-0 text-ink-3" aria-hidden />
        <input suppressHydrationWarning name="password" type="password" placeholder="Password" autoComplete="current-password" required className={input} aria-label="Password" />
      </div>

      <div className="mt-8 flex w-full items-center justify-between text-ink-3">
        <label className="flex items-center gap-2 text-sm">
          <input suppressHydrationWarning name="remember" type="checkbox" className="size-4 accent-[var(--ink)]" /> Remember me
        </label>
        <button type="button" className="text-sm underline underline-offset-2 hover:text-ink" onClick={() => setHint((v) => !v)}>
          Forgot password?
        </button>
      </div>
      {hint && (
        <p className="mt-3 w-full rounded-2xl bg-surface-2 px-4 py-3 text-xs text-ink-2" role="status">
          Ask a system administrator to reset it. You&apos;ll get a one-time password to use once.
        </p>
      )}

      <SubmitButton className="mt-8 h-11 w-full rounded-full" pendingLabel="Checking…">
        Sign in
      </SubmitButton>
      <p className="mt-4 text-center text-sm text-ink-3">Need an account? Ask your administrator.</p>
    </ActionForm>
  );
}
