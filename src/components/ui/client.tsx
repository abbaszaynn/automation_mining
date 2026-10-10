"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, startTransition, useActionState, useContext, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/action";
import { cn } from "@/lib/utils";
import { buttonClass } from "./primitives";

// ── Forms ────────────────────────────────────────────────────────────────────

/** Pending state of the enclosing ActionForm (it submits via onSubmit, so useFormStatus alone can't see it). */
const PendingContext = createContext(false);

/**
 * A form bound to a server action. Shows the outcome as a toast, can reset or
 * navigate on success, and keeps the user's input when the action fails.
 * (A plain `<form action>` would be cleared by React after every submit,
 * including a failed sign-in, so it is submitted from onSubmit instead.)
 */
export function ActionForm<T>({
  action,
  children,
  className,
  resetOnSuccess,
  redirectTo,
  onSuccess,
  id,
  refresh = true,
  inlineError,
}: {
  action: (fd: FormData) => Promise<ActionResult<T>>;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  /** Where to go on success. "{id}" is replaced with the returned data's id. */
  redirectTo?: string;
  onSuccess?: (data: T | undefined) => void;
  id?: string;
  /** Re-render server data after success (default). Off when the page itself would redirect away. */
  refresh?: boolean;
  /** Show a failure under the form as well as in a toast (sign-in and other short forms). */
  inlineError?: boolean;
}) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(async (_: ActionResult<T> | null, fd: FormData) => action(fd), null);

  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      if (state.message) toast.success(state.message);
      if (resetOnSuccess || !redirectTo) ref.current?.reset();
      onSuccess?.(state.data);
      if (redirectTo) {
        const id = (state.data as { id?: string } | undefined)?.id;
        router.push(id ? redirectTo.replace("{id}", id) : redirectTo.replace(/\/?\{id\}.*$/, ""));
      }
      else if (refresh) router.refresh();
    } else if (!inlineError) {
      toast.error(state.error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form
      ref={ref}
      id={id}
      className={className}
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const fd = new FormData(e.currentTarget);
        startTransition(() => formAction(fd));
      }}
    >
      <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
      {state && !state.ok && (
        <p
          role="alert"
          className={inlineError ? "mt-4 w-full rounded-xl bg-danger-soft px-4 py-2.5 text-sm text-danger animate-[fade-in_150ms_ease-out]" : "sr-only"}
        >
          {state.error}
        </p>
      )}
    </form>
  );
}

export function SubmitButton({
  children,
  pendingLabel,
  variant = "primary",
  size,
  className,
  name,
  value,
  formAction,
}: {
  children: ReactNode;
  pendingLabel?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "quiet";
  size?: "sm" | "md";
  className?: string;
  name?: string;
  value?: string;
  formAction?: (fd: FormData) => void;
}) {
  const inForm = useContext(PendingContext);
  const pending = useFormStatus().pending || inForm;
  return (
    <button
      type="submit"
      formAction={formAction}
      disabled={pending}
      aria-busy={pending}
      className={buttonClass(variant, size, className)}
      onClick={(e) => {
        // Forms with several submit buttons (Approve / Reject, Publish / Save
        // draft) need to know which one was pressed. The submitter's value is
        // not reliably in the action's FormData, so mirror it into a hidden field.
        const form = e.currentTarget.form;
        if (!form || !name) return;
        let hidden = form.querySelector<HTMLInputElement>(`input[type=hidden][data-submitter="${name}"]`);
        if (!hidden) {
          hidden = document.createElement("input");
          hidden.type = "hidden";
          hidden.name = name;
          hidden.dataset.submitter = name;
          form.appendChild(hidden);
        }
        hidden.value = value ?? "";
      }}
    >
      {pending && (
        <svg className="size-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
          <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      )}
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}

/** A one-click action (archive, approve…) with an optional confirm step. */
export function ActionButton<T>({
  action,
  children,
  confirm,
  variant = "secondary",
  size = "sm",
  className,
  fields,
  redirectTo,
}: {
  action: (fd: FormData) => Promise<ActionResult<T>>;
  children: ReactNode;
  confirm?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "quiet";
  size?: "sm" | "md";
  className?: string;
  fields?: Record<string, string>;
  redirectTo?: string;
}) {
  return (
    <ActionForm action={action} redirectTo={redirectTo} className="contents">
      {fields && Object.entries(fields).map(([k, v]) => <input suppressHydrationWarning key={k} type="hidden" name={k} value={v} />)}
      <ConfirmSubmit confirm={confirm} variant={variant} size={size} className={className}>
        {children}
      </ConfirmSubmit>
    </ActionForm>
  );
}

function ConfirmSubmit({
  confirm,
  children,
  ...rest
}: {
  confirm?: string;
  children: ReactNode;
  variant: "primary" | "secondary" | "ghost" | "danger" | "quiet";
  size: "sm" | "md";
  className?: string;
}) {
  const inForm = useContext(PendingContext);
  const pending = useFormStatus().pending || inForm;
  return (
    <button
      type="submit"
      disabled={pending}
      className={buttonClass(rest.variant, rest.size, rest.className)}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}

// ── Dialog ───────────────────────────────────────────────────────────────────

export function Dialog({
  trigger,
  title,
  description,
  children,
  open,
  onOpenChange,
  wide,
}: {
  trigger?: ReactNode;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  wide?: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px] data-[state=open]:animate-[fade-in_150ms_ease-out]" />
        <DialogPrimitive.Content
          className={cn(
            "fixed left-1/2 top-[8vh] z-50 max-h-[84vh] w-[calc(100vw-2rem)] -translate-x-1/2 overflow-y-auto rounded-xl border border-line bg-surface p-5 shadow-pop focus:outline-none",
            "data-[state=open]:animate-[pop-in_180ms_var(--ease-out-quint)]",
            wide ? "max-w-2xl" : "max-w-lg"
          )}
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <DialogPrimitive.Title className="text-lg font-semibold text-ink">{title}</DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-1 text-sm text-ink-2">{description}</DialogPrimitive.Description>
              ) : (
                <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close className={buttonClass("ghost", "sm", "size-8 px-0")} aria-label="Close">
              <X />
            </DialogPrimitive.Close>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export const DialogClose = DialogPrimitive.Close;

// ── Menu ─────────────────────────────────────────────────────────────────────

export function DropdownMenu({
  trigger,
  children,
  align = "end",
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    <Menu.Root>
      <Menu.Trigger asChild>{trigger}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align={align}
          sideOffset={6}
          className="z-50 min-w-48 rounded-lg border border-line bg-surface p-1 shadow-pop data-[state=open]:animate-[pop-in_140ms_var(--ease-out-quint)]"
        >
          {children}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function MenuItem({
  children,
  onSelect,
  danger,
}: {
  children: ReactNode;
  onSelect?: () => void;
  danger?: boolean;
}) {
  return (
    <Menu.Item
      onSelect={onSelect}
      className={cn(
        "flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-2 [&_svg]:size-4 [&_svg]:text-ink-3",
        danger ? "text-danger" : "text-ink"
      )}
    >
      {children}
    </Menu.Item>
  );
}

export const MenuSeparator = () => <Menu.Separator className="my-1 h-px bg-line" />;
export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <Menu.Label className="px-2 py-1 text-2xs font-semibold uppercase tracking-wide text-ink-3">{children}</Menu.Label>
);
