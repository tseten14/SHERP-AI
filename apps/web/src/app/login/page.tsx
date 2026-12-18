import { LaunchFilm } from "@/components/site/launch-film";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { GATE_COOKIE, gateTokenValid, safeNextPath } from "@/lib/site-gate.mjs";
import { accountServiceReady, registrationOpen } from "@/lib/accounts.mjs";
import { googleLoginConfigured } from "@/lib/google-login.mjs";
import { AccountUnavailable } from "@/components/account/account-unavailable";
import { AccountLayout } from "@/components/account/account-layout";
import { SignInForm } from "@/components/account/sign-in-form";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/login",
  "Sign in",
  "Sign in to your SherpAI workspace.",
  { noIndex: true },
);

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  if (!(await accountServiceReady()))
    return (
      <AccountUnavailable retry={"/login?next=" + encodeURIComponent(next)} />
    );
  if (await gateTokenValid((await cookies()).get(GATE_COOKIE)?.value))
    redirect(next);

  const signupHref =
    next === "/" ? "/signup" : `/signup?next=${encodeURIComponent(next)}`;

  return (
    <AccountLayout title="Sign in" description="Access your SherpAI workspace.">
      <SignInForm
        next={next}
        google={googleLoginConfigured()}
        initialError={
          Array.isArray(params.error) ? params.error[0] : params.error
        }
      />
      {registrationOpen() && (
        <p className="account-switch">
          New here? <Link href={signupHref}>Create an account</Link>
        </p>
      )}
      <LaunchFilm />
    </AccountLayout>
  );
}
