import { redirect } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Field, Input } from "@/components/ui/primitives";
import { setInitialPassword } from "@/server/auth/actions";
import { requirePartialSession } from "@/server/auth/session";

export const metadata = { title: "Choose your password" };

export default async function SetPassword() {
  const session = await requirePartialSession();
  if (!session.mfaPassed) redirect("/login/verify");
  if (!session.user.mustChangePassword) redirect("/");
  return (
    <div>
      <h1 className="text-2xl font-semibold text-ink">Choose your own password</h1>
      <p className="mt-1 text-base text-ink-2">The password you were given works once. Pick one only you know: at least 12 characters, mixing letters, numbers or symbols.</p>
      <ActionForm action={setInitialPassword} className="mt-8 flex flex-col gap-4">
        <Field label="New password" htmlFor="next">
          <Input id="next" name="next" type="password" autoComplete="new-password" minLength={12} required autoFocus />
        </Field>
        <Field label="Type it again" htmlFor="again">
          <Input id="again" name="again" type="password" autoComplete="new-password" minLength={12} required />
        </Field>
        <SubmitButton className="h-10 w-full">Save and continue</SubmitButton>
      </ActionForm>
    </div>
  );
}
