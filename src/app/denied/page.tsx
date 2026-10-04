import { ShieldAlert } from "lucide-react";
import { ButtonLink } from "@/components/ui/primitives";

export const metadata = { title: "No access" };

export default function Denied() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="max-w-sm text-center">
        <ShieldAlert className="mx-auto size-8 text-ink-3" />
        <h1 className="mt-4 text-xl font-semibold">Your role doesn&apos;t include this area</h1>
        <p className="mt-2 text-base text-ink-2">
          Access is set per role and per company. If you need it for your work, ask a system administrator.
        </p>
        <ButtonLink href="/my-work" variant="primary" className="mt-6">
          Go to my work
        </ButtonLink>
      </div>
    </main>
  );
}
