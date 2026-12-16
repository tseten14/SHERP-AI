import Link from "next/link";
import { StudioIcon } from "@/components/studio-icon";
import { cookies } from "next/headers";
import { GATE_COOKIE, parseGateSession } from "@/lib/site-gate.mjs";
import { registrationOpen } from "@/lib/accounts.mjs";
import { pageMetadata } from "@/lib/site";
import { guides } from "@/lib/site-guides.mjs";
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

  return (
    <section className="page wrap settings-page">
      <p className="eyebrow">Settings</p>
      <h1>Account and documentation</h1>
      <p className="page-lede">
        On the homepage or in a map workspace, press ⌘ K or Ctrl K to find a tool.
      </p>

      <div className="settings-grid">
        <article
          className="settings-card settings-card-wide"
          aria-labelledby="settings-account"
        >
          <h2 id="settings-account" className="studio-heading">
            <StudioIcon name="account" tone="blue" />
            Your account
          </h2>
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
              </Link>
              {registrationOpen() ? (
                <>
                  {" "}
                  or{" "}
                  <Link className="text-link" href="/signup?next=/settings">
                    create an account
                  </Link>
                  .
                </>
              ) : (
                ". Ask your workspace administrator for access."
              )}
            </p>
          )}
        </article>

        <article className="settings-card" aria-labelledby="settings-users">
          <h2 id="settings-users" className="studio-heading">
            <StudioIcon name="guide" tone="violet" />
            User guide
          </h2>
          <p className="settings-note">{guides["user-guide"].description}</p>
          <Link className="text-link" href="/settings/user-guide">
            Read the user guide
          </Link>
        </article>
        <article
          className="settings-card"
          aria-labelledby="settings-developers"
        >
          <h2 id="settings-developers" className="studio-heading">
            <StudioIcon name="code" tone="mint" />
            Developer documentation
          </h2>
          <p className="settings-note">{guides["developer-guide"].description}</p>
          <Link className="text-link" href="/settings/developer-guide">
            Read the developer guide
          </Link>
        </article>
      </div>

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
