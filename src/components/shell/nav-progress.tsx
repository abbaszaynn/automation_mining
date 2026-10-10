"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * A thin bar along the top while the next page loads. Starts on any click on
 * an internal link (or a programmatic navigation that calls startNavProgress)
 * and finishes when the URL changes.
 */
export function startNavProgress() {
  window.dispatchEvent(new Event("dz:nav-start"));
}

export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // same page / hash link
      if (/\/(file|export|template)(\/|$)/.test(url.pathname)) return; // downloads
      setState("loading");
    };
    const onStart = () => setState("loading");
    // Capture phase: next/link cancels the click before a bubbling listener runs.
    document.addEventListener("click", onClick, true);
    window.addEventListener("dz:nav-start", onStart);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("dz:nav-start", onStart);
    };
  }, []);

  useEffect(() => {
    setState((s) => (s === "loading" ? "done" : s));
    const t = setTimeout(() => setState((s) => (s === "done" ? "idle" : s)), 300);
    return () => clearTimeout(t);
  }, [pathname, search]);

  if (state === "idle") return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5">
      <div
        className={
          state === "loading"
            ? "h-full w-[85%] origin-left bg-ink animate-[nav-progress_8s_cubic-bezier(0.1,0.7,0.2,1)_forwards]"
            : "h-full w-full bg-ink opacity-0 transition-opacity duration-300"
        }
      />
    </div>
  );
}
