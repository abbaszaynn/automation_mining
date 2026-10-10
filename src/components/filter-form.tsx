"use client";

import { useRouter } from "next/navigation";
import { useRef, useTransition, type ReactNode } from "react";
import { startNavProgress } from "@/components/shell/nav-progress";
import { cn } from "@/lib/utils";

/**
 * A GET filter form that applies itself: dropdowns at once, text boxes a
 * moment after typing stops. Updates the URL in place (shareable, back button
 * works) without a full page reload. Enter still submits immediately.
 */
export function FilterForm({ action, className, children }: { action: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [pending, start] = useTransition();

  const apply = () => {
    window.clearTimeout(timer.current);
    if (!ref.current) return;
    const qs = new URLSearchParams();
    for (const [k, v] of new FormData(ref.current)) if (typeof v === "string" && v.trim() !== "") qs.set(k, v.trim());
    const url = qs.size ? `${action}?${qs}` : action;
    if (url === location.pathname + location.search) return;
    startNavProgress();
    start(() => router.replace(url, { scroll: false }));
  };

  return (
    <form
      ref={ref}
      action={action}
      role="search"
      aria-busy={pending}
      className={cn(className, "transition-opacity", pending && "opacity-70")}
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
      onChange={(e) => {
        const t = e.target as unknown as HTMLInputElement;
        window.clearTimeout(timer.current);
        if (t.tagName === "INPUT" && (t.type === "text" || t.type === "search")) timer.current = window.setTimeout(apply, 350);
        else apply();
      }}
    >
      {children}
    </form>
  );
}
