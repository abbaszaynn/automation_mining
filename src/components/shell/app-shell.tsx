"use client";

import * as Popover from "@radix-ui/react-popover";
import {
  Bell,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronsUpDown,
  CircleCheck,
  FileStack,
  Globe,
  Handshake,
  Briefcase,
  HardHat,
  Landmark,
  Inbox,
  LayoutGrid,
  ListChecks,
  LogOut,
  Map,
  Menu,
  ScrollText,
  Search,
  Settings,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState, useTransition, type ReactNode } from "react";
import { Mark } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { DropdownMenu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/client";
import { Avatar, Kbd } from "@/components/ui/primitives";
import { can, ROLE_LABEL, type Permission, type Role } from "@/lib/permissions";
import { cn, timeAgo } from "@/lib/utils";
import { signOut } from "@/server/auth/actions";
import { markAllRead, setScope } from "@/server/services/shell-actions";
import type { ShellData } from "@/server/services/shell";
import { CommandPalette } from "./command-palette";
import { NavProgress } from "./nav-progress";

type NavItem = { href: string; label: string; icon: ReactNode; perm?: Permission; count?: number; tone?: "danger" };

/**
 * App frame: a fixed left sidebar (brand, company, search, sections, account)
 * and a slim blurred top bar, in the monochrome style of the 21st.dev SaaS
 * template. Below 1024px the sidebar becomes a slide-in drawer.
 */
export function AppShell({
  user,
  scope,
  data,
  demo,
  children,
}: {
  user: { name: string; email: string; role: Role; title: string | null };
  scope: string;
  data: ShellData;
  /** Public portfolio demo: say so, and that changes don't last. */
  demo?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // The section being opened, highlighted at once while its page loads.
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    setOpen(false);
    setTarget(null);
  }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const groups: { label?: string; items: NavItem[] }[] = [
    {
      items: [
        { href: "/", label: "Overview", icon: <LayoutGrid />, perm: "dashboard.view" as Permission },
        { href: "/my-work", label: "My work", icon: <ListChecks />, perm: "tasks.own" as Permission, count: data.counts.myOpen },
        { href: "/portal", label: "My investment", icon: <Briefcase />, perm: "portal.view" as Permission },
      ],
    },
    {
      label: "Operations",
      items: [
        { href: "/deadlines", label: "Deadlines", icon: <CalendarClock />, perm: "tasks.view_all" as Permission, count: data.counts.overdue, tone: "danger" as const },
        { href: "/correspondence", label: "Letters", icon: <Inbox />, perm: "correspondence.view" as Permission, count: data.counts.triage },
        { href: "/approvals", label: "Approvals", icon: <CircleCheck />, perm: "approvals.decide" as Permission, count: data.counts.approvals },
        { href: "/projects", label: "Projects", icon: <HardHat />, perm: "projects.view" as Permission },
        { href: "/finance", label: "Finance", icon: <Landmark />, perm: "finance.view" as Permission },
      ],
    },
    {
      label: "Growth & assets",
      items: [
        { href: "/leads", label: "Leads & investors", icon: <Handshake />, perm: "leads.view" as Permission, count: data.counts.newLeads },
        { href: "/leases", label: "Mines & licences", icon: <Map />, perm: "leases.view" as Permission },
        { href: "/vault", label: "Document vault", icon: <FileStack />, perm: "vault.view" as Permission },
        { href: "/website", label: "Website", icon: <Globe />, perm: "website.manage" as Permission },
      ],
    },
    {
      label: "Administration",
      items: [
        { href: "/admin/team", label: "People & access", icon: <Users />, perm: "team.manage" as Permission },
        { href: "/admin/audit", label: "Audit trail", icon: <ScrollText />, perm: "audit.view" as Permission },
        { href: "/admin/settings", label: "Settings", icon: <Settings />, perm: "settings.manage" as Permission },
      ],
    },
  ]
    .map((g) => ({ ...g, items: (g.items as NavItem[]).filter((i) => !i.perm || can(user.role, i.perm)) }))
    .filter((g) => g.items.length > 0);

  // Phone tab bar: the four most-used sections this person can open, then "More".
  const TAB_ORDER = ["/", "/portal", "/my-work", "/deadlines", "/finance", "/leads", "/correspondence", "/vault", "/website"];
  const SHORT: Record<string, string> = { "/leads": "Leads", "/correspondence": "Letters", "/vault": "Vault", "/portal": "Investment" };
  const tabs = groups
    .flatMap((g) => g.items)
    .filter((i) => TAB_ORDER.includes(i.href))
    .sort((a, b) => TAB_ORDER.indexOf(a.href) - TAB_ORDER.indexOf(b.href))
    .slice(0, 4);

  const current = target ?? pathname;
  const isActive = (href: string) => (href === "/" ? current === "/" : current === href || current.startsWith(href + "/"));

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between px-5">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Durr & Zircon Operations, home">
          <Mark className="size-8" />
          <span className="leading-tight">
            <span className="block text-sm font-semibold text-ink">Durr &amp; Zircon</span>
            <span className="block text-2xs text-ink-3">Operations</span>
          </span>
        </Link>
        <button className="rounded-md p-1.5 text-ink-3 hover:bg-surface-2 hover:text-ink lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
          <X className="size-5" />
        </button>
      </div>

      <div className="flex flex-col gap-2 px-3">
        <ScopeSwitcher companies={data.companies} scope={scope} wide />
        <button
          onClick={() => setPaletteOpen(true)}
          className="flex h-9 w-full items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm text-ink-3 transition-colors hover:border-line-strong hover:text-ink-2"
        >
          <Search className="size-4" />
          <span className="flex-1 text-left">Search…</span>
          <span className="flex gap-1">
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>
      </div>

      <nav className="mt-3 flex-1 overflow-y-auto px-3 pb-4 [scrollbar-width:thin]" aria-label="Main">
        {groups.map((g, gi) => (
          <div key={gi} className="mt-5 first:mt-1">
            {g.label && <p className="px-3 pb-1.5 text-2xs font-medium uppercase tracking-wider text-ink-3">{g.label}</p>}
            <ul className="flex flex-col gap-0.5">
              {g.items.map((i) => {
                const active = isActive(i.href);
                return (
                  <li key={i.href}>
                    <Link
                      href={i.href}
                      onClick={() => setTarget(i.href)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group flex h-9 items-center gap-3 rounded-lg px-3 text-sm transition-colors [&_svg]:size-[17px] [&_svg]:shrink-0",
                        active ? "bg-surface-2 font-medium text-ink" : "text-ink-2 hover:bg-surface-2/60 hover:text-ink"
                      )}
                    >
                      <span className={cn(active ? "text-ink" : "text-ink-3 group-hover:text-ink-2")}>{i.icon}</span>
                      <span className="flex-1 truncate">{i.label}</span>
                      {!!i.count && (
                        <span
                          className={cn(
                            "tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-semibold",
                            i.tone === "danger" ? "bg-danger text-white" : "bg-ink text-canvas"
                          )}
                        >
                          {i.count}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-line/60 p-3">
        <DropdownMenu
          align="start"
          trigger={
            <button className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-surface-2" aria-label="Account menu">
              <Avatar name={user.name} size={34} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">{user.name}</span>
                <span className="block truncate text-xs text-ink-3">{user.title ?? ROLE_LABEL[user.role]}</span>
              </span>
              <ChevronsUpDown className="size-4 text-ink-3" />
            </button>
          }
        >
          <MenuLabel>{user.email}</MenuLabel>
          <Link href="/account">
            <MenuItem>
              <UserRound /> Account &amp; security
            </MenuItem>
          </Link>
          <MenuSeparator />
          <MenuItem danger onSelect={() => signOut()}>
            <LogOut /> Sign out
          </MenuItem>
        </DropdownMenu>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-line/60 bg-sunk lg:block">{sidebar}</aside>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px] animate-[fade-in_150ms_ease-out]" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[284px] max-w-[85vw] border-r border-line bg-sunk shadow-pop animate-[slide-in_220ms_var(--ease-out-quint)]">
            {sidebar}
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line/50 bg-header px-4 backdrop-blur-md sm:px-6">
        <button type="button" className="-ml-1 inline-flex size-9 items-center justify-center rounded-md text-ink lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="size-5" />
        </button>
        <Link href="/" className="flex items-center lg:hidden" aria-label="Home">
          <Mark className="size-7" />
        </Link>
        {demo && (
          <span className="truncate rounded-full border border-info/30 bg-info-soft px-2.5 py-1 text-2xs font-medium text-info" title="Shared demo accounts. Everything is reset every night.">
            Live demo<span className="hidden sm:inline"> · changes reset every night</span>
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <button
            onClick={() => setPaletteOpen(true)}
            className="inline-flex size-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink lg:hidden"
            aria-label="Search"
          >
            <Search className="size-[18px]" />
          </button>
          <ThemeToggle />
          <Notifications data={data} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl px-4 pb-28 pt-6 sm:px-6 sm:pt-8 lg:px-10 lg:pb-16">{children}</main>

      {/* Phone tab bar */}
      <nav
        aria-label="Quick"
        className="fixed inset-x-0 bottom-0 z-30 grid border-t border-line/60 bg-header pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
        style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}
      >
        {tabs.map((t) => {
          const active = isActive(t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              onClick={() => setTarget(t.href)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] transition-colors [&_svg]:size-5",
                active ? "font-medium text-ink" : "text-ink-3 active:text-ink"
              )}
            >
              {t.icon}
              <span className="max-w-full truncate px-1">{SHORT[t.href] ?? t.label}</span>
              {!!t.count && (
                <span
                  className={cn(
                    "tabular absolute left-1/2 top-2 ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold",
                    t.tone === "danger" ? "bg-danger text-white" : "bg-ink text-canvas"
                  )}
                >
                  {t.count}
                </span>
              )}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-16 flex-col items-center justify-center gap-1 text-[11px] text-ink-3 active:text-ink [&_svg]:size-5"
        >
          <Menu />
          More
        </button>
      </nav>

      <Suspense>
        <NavProgress />
      </Suspense>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} role={user.role} />
    </div>
  );
}

function ScopeSwitcher({
  companies,
  scope,
  className,
  wide,
}: {
  companies: { id: string; name: string }[];
  scope: string;
  className?: string;
  wide?: boolean;
}) {
  const [pending, start] = useTransition();
  const router = useRouter();
  if (companies.length <= 1) return null;
  const current = companies.find((c) => c.id === scope)?.name ?? "All companies";
  return (
    <div className={className}>
      <DropdownMenu
        align={wide ? "start" : "end"}
        trigger={
          <button
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-pill px-3 text-xs text-ink-2 transition-[opacity,color] hover:text-ink",
              wide && "h-10 w-full justify-between rounded-lg bg-surface text-sm",
              pending && "opacity-60"
            )}
            aria-label={`Viewing ${current}. Change company`}
          >
            <Building2 className="size-3.5" />
            <span className="max-w-36 truncate">{current}</span>
            <ChevronDown className="size-3.5" />
          </button>
        }
      >
        <MenuLabel>Show records for</MenuLabel>
        {[{ id: "all", name: "All group companies" }, ...companies].map((c) => (
          <MenuItem
            key={c.id}
            onSelect={() =>
              start(async () => {
                await setScope(c.id);
                router.refresh();
              })
            }
          >
            <span className={cn("size-1.5 rounded-full", c.id === scope ? "bg-ink" : "bg-transparent")} />
            {c.name}
          </MenuItem>
        ))}
      </DropdownMenu>
    </div>
  );
}

function Notifications({ data }: { data: ShellData }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button className="relative inline-flex size-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink" aria-label={`Notifications, ${data.unread} unread`}>
          <Bell className="size-[18px]" />
          {data.unread > 0 && (
            <span className="tabular absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-ink px-1 text-[10px] font-bold text-canvas">
              {data.unread > 9 ? "9+" : data.unread}
            </span>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={10}
          className="z-50 w-[min(380px,calc(100vw-2rem))] rounded-xl border border-line bg-surface shadow-pop data-[state=open]:animate-[pop-in_140ms_var(--ease-out-quint)]"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <p className="text-sm font-semibold">Notifications</p>
            {data.unread > 0 && (
              <button
                disabled={pending}
                onClick={() => start(async () => { await markAllRead(); router.refresh(); })}
                className="text-xs font-medium text-ink-2 hover:text-ink hover:underline"
              >
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-[60vh] overflow-y-auto">
            {data.recent.length === 0 && (
              <li className="px-4 py-8 text-center text-sm text-ink-3">Nothing yet. Reminders, escalations and new leads appear here.</li>
            )}
            {data.recent.map((n) => (
              <li key={n.id} className="border-b border-line last:border-0">
                <Popover.Close asChild>
                  <Link href={n.link ?? "#"} className="flex gap-3 px-4 py-3 hover:bg-surface-2">
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-ink")} />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-ink">{n.title}</span>
                      <span className="line-clamp-2 block text-xs text-ink-2">{n.body}</span>
                      <span className="mt-0.5 block text-2xs text-ink-3">{timeAgo(n.createdAt)}</span>
                    </span>
                  </Link>
                </Popover.Close>
              </li>
            ))}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
