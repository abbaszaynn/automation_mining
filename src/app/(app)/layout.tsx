import { cookies } from "next/headers";
import { AppShell } from "@/components/shell/app-shell";
import { requireUser, SCOPE_COOKIE } from "@/server/auth/session";
import { env } from "@/server/env";
import { loadShell } from "@/server/services/shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { session, ctx } = await requireUser();
  const data = await loadShell(ctx, session.user.id);
  const scope = (await cookies()).get(SCOPE_COOKIE)?.value ?? "all";
  const u = session.user;
  return (
    <AppShell user={{ name: u.name, email: u.email, role: u.role, title: u.title }} scope={scope} data={data} demo={env.demoMode}>
      {children}
    </AppShell>
  );
}
