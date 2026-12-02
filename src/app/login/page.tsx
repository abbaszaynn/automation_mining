import { redirect } from "next/navigation";
import { type DemoAccount, DemoLogins } from "@/components/ui/demo-logins";
import LoginForm from "@/components/ui/login-form";
import { signIn } from "@/server/auth/actions";
import { getSession } from "@/server/auth/session";
import { env } from "@/server/env";

export const metadata = { title: "Sign in" };

const DEMO_ACCOUNTS: DemoAccount[] = [
  { email: "zain@gbmines.com", name: "Zain Abbas", role: "CEO & Director", sees: "everything, admin" },
  { email: "tabish@gbmines.com", name: "Tabish Hassan", role: "CEO", sees: "all companies" },
  { email: "kumail@gbmines.com", name: "Kumail Abbas", role: "Project Director", sees: "site, projects" },
  { email: "zubair@gbmines.com", name: "Zubair Abbas", role: "Legal Advisor", sees: "licences, deadlines" },
  { email: "investor.demo@gbmines.com", name: "Sample Investor", role: "Investor", sees: "investor portal only" },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const session = await getSession();
  if (session?.mfaPassed) redirect("/");
  const { next } = await searchParams;
  return (
    <>
      <LoginForm action={signIn} next={next} />
      {env.demoMode && env.demoPassword && <DemoLogins action={signIn} accounts={DEMO_ACCOUNTS} password={env.demoPassword} />}
    </>
  );
}
