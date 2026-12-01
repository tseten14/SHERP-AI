import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { GATE_COOKIE, gateTokenValid, safeNextPath } from "@/lib/site-gate.mjs";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/login",
  "Sign in",
  "Sign in with a SherpAI account stored on this computer.",
  { noIndex: true },
);

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  if (await gateTokenValid((await cookies()).get(GATE_COOKIE)?.value))
    redirect(next);

  const signupHref = next === "/" ? "/signup" : `/signup?next=${encodeURIComponent(next)}`;

  return (
    <section className="wrap gate">
      <h1>Sign in</h1>
      <p>Use the account you created on this computer.</p>
      {params.error ? (
        <p className="gate-error" role="alert">
          {params.error === "unavailable"
            ? "The account database is unavailable. Try again."
            : "The username or password is incorrect."}
        </p>
      ) : null}
      <form className="gate-form" method="post" action="/api/login">
        <input type="hidden" name="next" value={next} />
        <label>
          Username
          <input
            name="username"
            autoComplete="username"
            required
            spellCheck={false}
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        <button className="button primary" type="submit">
          Sign in
        </button>
      </form>
      <p className="gate-switch">
        New here? <Link href={signupHref}>Create an account</Link>
      </p>
    </section>
  );
}
