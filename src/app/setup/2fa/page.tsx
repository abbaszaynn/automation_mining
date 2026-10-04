import { beginTotpSetup } from "@/server/auth/actions";
import { requirePartialSession } from "@/server/auth/session";
import { totpQr } from "@/server/auth/totp";
import { TotpSetupForm } from "./setup-form";

export const metadata = { title: "Set up two-factor sign-in" };
export const dynamic = "force-dynamic";

export default async function SetupTwoFactor() {
  const session = await requirePartialSession();
  const { secret } = await beginTotpSetup();
  const { dataUrl } = await totpQr(secret, session.user.email);

  return (
    <div>
      <h1 className="text-2xl font-semibold text-ink">Protect your account</h1>
      <p className="mt-1 text-base text-ink-2">
        Every account needs a second step at sign-in, so a stolen password alone cannot open company records.
      </p>
      <ol className="mt-6 flex flex-col gap-5 text-sm text-ink-2">
        <li>
          <span className="font-medium text-ink">1. Install an authenticator app</span> on your phone: Google Authenticator,
          Microsoft Authenticator or 1Password all work.
        </li>
        <li>
          <span className="font-medium text-ink">2. Scan this code</span> with the app.
          <div className="mt-3 flex items-center gap-4 rounded-xl border border-line bg-surface p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dataUrl} alt="QR code for your authenticator app" width={132} height={132} className="rounded-md bg-white p-1" />
            <div className="min-w-0 text-xs text-ink-3">
              Can&apos;t scan? Enter this key by hand:
              <code className="mt-1 block break-all font-mono text-sm text-ink">{secret.match(/.{1,4}/g)?.join(" ")}</code>
            </div>
          </div>
        </li>
        <li>
          <span className="font-medium text-ink">3. Enter the 6-digit code</span> the app shows.
          <TotpSetupForm secret={secret} />
        </li>
      </ol>
    </div>
  );
}
