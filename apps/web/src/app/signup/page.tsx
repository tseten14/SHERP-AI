import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { GATE_COOKIE, gateTokenValid, safeNextPath } from "@/lib/site-gate.mjs";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/signup",
  "Create account",
  "Create a SherpAI account on this computer.",
  { noIndex: true },
);

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  if (await gateTokenValid((await cookies()).get(GATE_COOKIE)?.value))
    redirect(next);
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  const errorText: Record<string, string> = {
    invalid: "Use 3–32 letters, numbers, or underscores.",
    short: "Use a password of at least 8 characters.",
    mismatch: "The passwords do not match.",
    taken: "That username is already in use.",
    unavailable: "The account database is unavailable. Try again.",
    rejected: "Submit the form from this site.",
  };
  const message = errorText[error ?? ""];

  const loginHref = next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`;

  return (
    <section className="wrap gate">
      <h1>Create account</h1>
      <p>New accounts are saved in the local database on this computer.</p>
      {message ? (
        <p className="gate-error" role="alert">
          {message}
        </p>
      ) : null}
      <form className="gate-form" method="post" action="/api/signup">
        <input type="hidden" name="next" value={next} />
        <label>
          Username
          <input
            name="username"
            autoComplete="username"
            required
            minLength={3}
            maxLength={32}
            pattern="[A-Za-z0-9_]+"
            spellCheck={false}
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
          />
        </label>
        <label>
          Confirm password
          <input
            name="confirm"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
          />
        </label>
        <button className="button primary" type="submit">
          Create account
        </button>
      </form>
      <p className="gate-switch">
        Already have an account? <Link href={loginHref}>Sign in</Link>
      </p>
    </section>
  );
}
