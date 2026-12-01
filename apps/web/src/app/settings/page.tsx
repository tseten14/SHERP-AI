import Link from "next/link";
import { cookies } from "next/headers";
import { GATE_COOKIE, parseGateSession } from "@/lib/site-gate.mjs";
import { readRepoDoc } from "@/lib/read-repo-doc";
import { renderDoc } from "@/lib/render-doc";
import { pageMetadata } from "@/lib/site";
import "./settings.css";

export const metadata = pageMetadata(
  "/settings",
  "Settings",
  "Account, product guide, and system design for this SherpAI deployment.",
  { noIndex: true },
);

function formatExpiry(ms: number) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(ms));
}

export default async function SettingsPage() {
  const session = await parseGateSession(
    (await cookies()).get(GATE_COOKIE)?.value,
  );
  const guide = renderDoc(readRepoDoc("USER_GUIDE.md"));
  const design = renderDoc(readRepoDoc("SYSTEM_DESIGN.md"));

  return (
    <section className="page wrap settings-page">
      <p className="eyebrow">Settings</p>
      <h1>Account and reference</h1>
      <p className="page-lede">
        Who is signed in, how to use SherpAI, and how the software is put
        together.
      </p>

      <article
        className="settings-card settings-card-wide"
        aria-labelledby="settings-account"
      >
        <h2 id="settings-account">Your account</h2>
        {session ? (
          <dl className="settings-dl">
            <div>
              <dt>Username</dt>
              <dd className="settings-mono">{session.username}</dd>
            </div>
            <div>
              <dt>Session expires</dt>
              <dd>{formatExpiry(session.expiresAt)}</dd>
            </div>
            <div>
              <dt>Sign out</dt>
              <dd>
                <form action="/api/logout" method="post">
                  <button className="button" type="submit">
                    Sign out
                  </button>
                </form>
              </dd>
            </div>
          </dl>
        ) : (
          <p>
            You are not signed in.{" "}
            <Link className="text-link" href="/login?next=/settings">
              Sign in
            </Link>{" "}
            or{" "}
            <Link className="text-link" href="/signup">
              create an account
            </Link>
            .
          </p>
        )}
      </article>

      <article
        className="settings-card settings-card-wide settings-prose"
        aria-labelledby="settings-docs"
      >
        <h2 id="settings-docs">Documentation</h2>
        <p className="settings-note">
          One guide for using the whole app. The same text is stored at{" "}
          <code className="settings-path">docs/USER_GUIDE.md</code>.
        </p>
        {guide}
      </article>

      <article
        className="settings-card settings-card-wide settings-prose"
        aria-labelledby="settings-design"
      >
        <h2 id="settings-design">System design</h2>
        <p className="settings-note">
          For people changing the software. The same text is stored at{" "}
          <code className="settings-path">docs/SYSTEM_DESIGN.md</code>.
        </p>
        {design}
      </article>

      <p className="settings-back">
        <Link className="text-link" href="/">
          Back to home
        </Link>
        {" · "}
        <Link className="text-link" href="/map">
          Open Explore Map
        </Link>
      </p>
    </section>
  );
}
