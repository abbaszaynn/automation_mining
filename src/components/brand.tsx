import { cn } from "@/lib/utils";

/** The mark: an isometric block of ground, drawn as one stroke family. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7", className)} aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-ink" />
      <path d="M16 6 25 11.5v9L16 26l-9-5.5v-9z" fill="none" stroke="var(--canvas)" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M7 11.5 16 17l9-5.5M16 17v9" fill="none" stroke="var(--canvas)" strokeWidth="2.2" strokeLinejoin="round" opacity=".55" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <Mark />
      <span className="leading-tight">
        <span className="block text-sm font-semibold text-ink">Durr &amp; Zircon</span>
        <span className="block text-2xs text-ink-3">Operations</span>
      </span>
    </span>
  );
}
