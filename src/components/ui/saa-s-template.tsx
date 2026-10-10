import { ArrowRight } from "lucide-react";
import Link from "next/link";
import React from "react";
import { cn } from "@/lib/utils";

/*
 * 21st.dev "SaaS template" (@waleedkibhen), integrated as building blocks.
 *
 * Changes from the original, all deliberate:
 *  - Colours come from theme tokens, so the black original also has a white
 *    twin (the theme toggle switches between them).
 *  - Icons are lucide-react, per the integration guide.
 *  - Poppins is self-hosted via next/font instead of a runtime Google Fonts
 *    @import (blocked by our CSP; also a data-residency concern).
 *  - The two CDN images (glow + dashboard screenshot) are replaced by
 *    <GlowFrame>: a CSS light spill behind real, live content.
 *  - The marketing nav lives in components/shell/app-shell.tsx, where it is
 *    the platform's real navigation.
 */

// ── Button ───────────────────────────────────────────────────────────────────

type Variant = "default" | "secondary" | "ghost" | "gradient";
type Size = "default" | "sm" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4";

const variants: Record<Variant, string> = {
  default: "bg-accent text-on-accent hover:bg-accent-hover",
  secondary: "bg-surface-2 text-ink hover:bg-line",
  ghost: "text-ink hover:bg-surface-2",
  gradient:
    "bg-[linear-gradient(to_bottom,var(--accent),var(--accent),var(--accent-fade))] text-on-accent hover:scale-105 active:scale-95",
};

const sizes: Record<Size, string> = {
  default: "h-10 px-4 py-2 text-sm",
  sm: "h-10 px-5 text-sm",
  lg: "h-12 px-8 text-base",
};

export function saasButtonClass(variant: Variant = "default", size: Size = "default", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }
>(({ variant = "default", size = "default", className, ...props }, ref) => (
  <button ref={ref} className={saasButtonClass(variant, size, className)} {...props} />
));
Button.displayName = "Button";

// ── Hero pieces ──────────────────────────────────────────────────────────────

/** The pill above the headline ("New version of template is out! Read more"). */
export function AnnouncementPill({
  children,
  href,
  cta = "Read more",
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  href?: string;
  cta?: string;
  tone?: "neutral" | "danger";
  className?: string;
}) {
  return (
    <aside
      className={cn(
        "inline-flex max-w-full flex-wrap items-center justify-center gap-2 rounded-full border px-4 py-2 backdrop-blur-sm",
        tone === "danger" ? "border-danger/40 bg-danger-soft" : "border-line-strong bg-pill",
        className
      )}
    >
      <span className={cn("text-center text-xs", tone === "danger" ? "text-danger" : "text-ink-2")}>{children}</span>
      {href && (
        <Link
          href={href}
          className={cn(
            "flex items-center gap-1 whitespace-nowrap text-xs font-medium transition-all hover:text-ink active:scale-95",
            tone === "danger" ? "text-danger" : "text-ink-2"
          )}
        >
          {cta}
          <ArrowRight className="size-3" aria-hidden />
        </Link>
      )}
    </aside>
  );
}

/** The template's headline: large, tight, ink fading to 60%. */
export function GradientHeading({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <h1
      className={cn("text-heading-gradient max-w-3xl px-2 text-center text-4xl font-medium leading-tight md:text-5xl lg:text-6xl", className)}
      style={{ letterSpacing: "-0.05em" }}
    >
      {children}
    </h1>
  );
}

/** Centred hero block with the template's fade-in entrance. */
export function HeroSection({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("relative flex flex-col items-center px-2 pt-6 animate-[fade-up_0.3s_ease-out]", className)}>
      {children}
    </section>
  );
}

/**
 * Stand-in for the template's glow + screenshot: a soft light spill above a
 * framed panel. Put live content inside instead of an image.
 */
export function GlowFrame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("relative w-full", className)}>
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[-12%] h-[70%] w-[90%] -translate-x-1/2"
        style={{ background: "radial-gradient(50% 50% at 50% 50%, var(--glow), transparent 70%)" }}
      />
      <div aria-hidden className="pointer-events-none absolute inset-x-[15%] -top-px h-px bg-[linear-gradient(to_right,transparent,var(--ink-3),transparent)] opacity-60" />
      <div className="relative z-10 rounded-xl border border-line bg-surface/90 shadow-pop backdrop-blur-sm">{children}</div>
    </div>
  );
}
