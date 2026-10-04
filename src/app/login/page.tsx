import { redirect } from "next/navigation";
import LoginForm from "@/components/ui/login-form";
import { signIn } from "@/server/auth/actions";
import { getSession } from "@/server/auth/session";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const session = await getSession();
  if (session?.mfaPassed) redirect("/");
  const { next } = await searchParams;
  return <LoginForm action={signIn} next={next} />;
}
