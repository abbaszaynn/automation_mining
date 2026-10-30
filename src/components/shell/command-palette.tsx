"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import { ArrowRight, FilePlus2, MailPlus, Search, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { can, type Role } from "@/lib/permissions";
import { globalSearch, type SearchHit } from "@/server/services/shell-actions";

const PAGES: { label: string; href: string; perm?: Parameters<typeof can>[1] }[] = [
  { label: "Command center", href: "/", perm: "dashboard.view" },
  { label: "My work", href: "/my-work", perm: "tasks.own" },
  { label: "My investment", href: "/portal", perm: "portal.view" },
  { label: "Deadlines", href: "/deadlines", perm: "tasks.view_all" },
  { label: "Correspondence", href: "/correspondence", perm: "correspondence.view" },
  { label: "Approvals", href: "/approvals", perm: "approvals.decide" },
  { label: "Leads & investors", href: "/leads", perm: "leads.view" },
  { label: "Mines & licences", href: "/leases", perm: "leases.view" },
  { label: "Projects", href: "/projects", perm: "projects.view" },
  { label: "Finance", href: "/finance", perm: "finance.view" },
  { label: "Document vault", href: "/vault", perm: "vault.view" },
  { label: "Website content", href: "/website", perm: "website.manage" },
  { label: "People & access", href: "/admin/team", perm: "team.manage" },
  { label: "Audit trail", href: "/admin/audit", perm: "audit.view" },
  { label: "Settings", href: "/admin/settings", perm: "settings.manage" },
  { label: "Account & security", href: "/account" },
];

export function CommandPalette({ open, onOpenChange, role }: { open: boolean; onOpenChange: (v: boolean) => void; role: Role }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) setQ("");
  }, [open]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        setHits(await globalSearch(q));
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  const actions = [
    { label: "Log a new letter", href: "/correspondence/new", icon: <MailPlus />, perm: "correspondence.manage" as const },
    { label: "Add a lead", href: "/leads/new", icon: <UserPlus />, perm: "leads.manage" as const },
    { label: "Upload to the vault", href: "/vault/upload", icon: <FilePlus2 />, perm: "vault.manage" as const },
  ].filter((a) => can(role, a.perm));

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-surface shadow-pop data-[state=open]:animate-[pop-in_160ms_var(--ease-out-quint)]">
          <DialogPrimitive.Title className="sr-only">Search and commands</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Search records or jump to a page</DialogPrimitive.Description>
          <Command shouldFilter={q.trim().length < 2} loop>
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search className="size-4 text-ink-3" />
              <Command.Input
                value={q}
                onValueChange={setQ}
                placeholder="Search letters, leads, leases, documents…"
                className="h-12 flex-1 bg-transparent text-md text-ink outline-none placeholder:text-ink-3"
              />
              {loading && <span className="text-xs text-ink-3">Searching…</span>}
            </div>
            <Command.List className="max-h-[56vh] overflow-y-auto p-2">
              <Command.Empty className="px-3 py-8 text-center text-sm text-ink-3">
                {q.trim().length < 2 ? "Type to search." : loading ? "Searching…" : `Nothing matches "${q}".`}
              </Command.Empty>
              {hits.length > 0 && (
                <Group heading="Records">
                  {hits.map((h) => (
                    <Item key={h.href} value={h.href} onSelect={() => go(h.href)}>
                      <span className="w-16 shrink-0 text-2xs font-semibold uppercase tracking-wide text-ink-3">{h.type}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-ink">{h.title}</span>
                        {h.sub && <span className="block truncate text-xs text-ink-3">{h.sub}</span>}
                      </span>
                    </Item>
                  ))}
                </Group>
              )}
              {q.trim().length < 2 && actions.length > 0 && (
                <Group heading="Create">
                  {actions.map((a) => (
                    <Item key={a.href} value={a.label} onSelect={() => go(a.href)}>
                      <span className="text-ink-3 [&_svg]:size-4">{a.icon}</span>
                      {a.label}
                    </Item>
                  ))}
                </Group>
              )}
              {q.trim().length < 2 && (
                <Group heading="Go to">
                  {PAGES.filter((p) => !p.perm || can(role, p.perm)).map((p) => (
                    <Item key={p.href} value={p.label} onSelect={() => go(p.href)}>
                      <ArrowRight className="size-4 text-ink-3" />
                      {p.label}
                    </Item>
                  ))}
                </Group>
              )}
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Group({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <Command.Group
      heading={heading}
      className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-ink-3"
    >
      {children}
    </Command.Group>
  );
}

function Item({ children, onSelect, value }: { children: ReactNode; onSelect: () => void; value: string }) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="flex cursor-default items-center gap-3 rounded-lg px-3 py-2 text-sm data-[selected=true]:bg-surface-2"
    >
      {children}
    </Command.Item>
  );
}
