import { SignupPasswords } from "@/components/account/signup-passwords";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { GATE_COOKIE, gateTokenValid, safeNextPath } from "@/lib/site-gate.mjs";
import { accountServiceReady, registrationOpen } from "@/lib/accounts.mjs";
import { AccountUnavailable } from "@/components/account/account-unavailable";
import { AccountLayout } from "@/components/account/account-layout";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/signup",
  "Create account",
  "Create an account for this SherpAI workspace.",
  { noIndex: true },
);

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  if (!(await accountServiceReady()))
    return (
      <AccountUnavailable retry={"/signup?next=" + encodeURIComponent(next)} />
    );
  if (await gateTokenValid((await cookies()).get(GATE_COOKIE)?.value))
    redirect(next);
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  const errorText: Record<string, string> = {
    invalid: "Use 3–32 letters, numbers, or underscores.",
    short: "Use a password with 8–200 characters.",
    mismatch: "The passwords do not match.",
    taken: "That username is already in use.",
    unavailable: "The account database is unavailable. Try again.",
    rejected: "Submit the form from this site.",
    throttled: "Too many registration attempts. Wait a minute and try again.",
  };
  const message =
    error && Object.hasOwn(errorText, error) ? errorText[error] : "";

  const loginHref =
    next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`;

  if (!registrationOpen())
    return (
      <AccountLayout
        title="Request access"
        description="Ask your workspace administrator for a SherpAI account."
      >
        <p className="account-switch">
          <Link href={loginHref}>Sign in</Link>
        </p>
      </AccountLayout>
    );

  return (
    <AccountLayout
      title="Create account"
      description="Choose a username and password for this workspace."
    >
      <form className="account-form" method="post" action="/api/signup">
        <input type="hidden" name="next" value={next} />
        {message && (
          <p className="gate-error" role="alert">
            {message}
          </p>
        )}
        <div className="account-field">
          <label htmlFor="signup-username">Username</label>
          <input
            id="signup-username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            aria-describedby="signup-username-hint"
            required
            minLength={3}
            maxLength={32}
            pattern="[A-Za-z0-9_]+"
            spellCheck={false}
          />
          <p id="signup-username-hint" className="account-hint">
            3–32 letters, numbers, or underscores.
          </p>
        </div>
        <SignupPasswords />
        <button className="account-submit" type="submit">
          Create account
        </button>
        <a
          className="account-submit account-google"
          href={`/api/login/google?next=${encodeURIComponent(next)}`}
        >
          Continue with Gmail
        </a>
      </form>
      <p className="account-switch">
        Already have an account? <Link href={loginHref}>Sign in</Link>
      </p>
    </AccountLayout>
  );
}
