import { redirect } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Field, Input } from "@/components/ui/primitives";
import { signOut, verifySecondFactor } from "@/server/auth/actions";
import { requirePartialSession } from "@/server/auth/session";

export const metadata = { title: "Confirm it's you" };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const session = await requirePartialSession();
  if (session.mfaPassed) redirect("/");
  if (!session.user.totpEnabled) redirect("/setup/2fa");
  const { next } = await searchParams;

  return (
    <div>
      <h1 className="text-2xl font-semibold text-ink">Confirm it&apos;s you</h1>
      <p className="mt-1 text-base text-ink-2">
        Open your authenticator app and enter the 6-digit code for <strong className="font-medium text-ink">Durr &amp; Zircon Ops</strong>.
      </p>
      <ActionForm action={verifySecondFactor} className="mt-8 flex flex-col gap-4">
        <input suppressHydrationWarning type="hidden" name="next" value={next ?? ""} />
        <Field label="Code" htmlFor="code" hint="Lost your phone? Enter one of your recovery codes instead.">
          <Input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            autoFocus
            maxLength={11}
            className="h-11 text-center font-mono text-lg tracking-[0.3em]"
          />
        </Field>
        <SubmitButton className="h-10 w-full" pendingLabel="Verifying…">
          Verify and continue
        </SubmitButton>
      </ActionForm>
      <form action={signOut} className="mt-6">
        <button className="text-sm text-ink-3 underline-offset-4 hover:text-ink hover:underline">
          Use a different account
        </button>
      </form>
    </div>
  );
}
