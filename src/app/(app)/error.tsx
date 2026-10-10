"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/primitives";

/** Keeps the sidebar usable when one page fails, and offers a retry. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
      <TriangleAlert className="size-8 text-warn" aria-hidden />
      <h1 className="mt-4 text-xl font-semibold text-ink">This page didn&apos;t load</h1>
      <p className="mt-2 text-ink-2">
        Something went wrong on our side. Try again; if it keeps happening, tell your administrator
        {error.digest ? <> and quote reference <code className="font-mono text-xs">{error.digest}</code></> : null}.
      </p>
      <div className="mt-6 flex gap-2">
        <Button variant="primary" onClick={reset}>
          <RotateCcw /> Try again
        </Button>
        <ButtonLink href="/">Go to overview</ButtonLink>
      </div>
    </div>
  );
}
