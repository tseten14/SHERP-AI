import Link from "next/link";
import { cookies } from "next/headers";
import { GATE_COOKIE, parseGateSession } from "@/lib/site-gate.mjs";
import { pageMetadata } from "@/lib/site";
import {
  settingsDocumentation,
  systemDesignSections,
} from "@/lib/settings-content";
import "./settings.css";

export const metadata = pageMetadata(
  "/settings",
  "Settings",
  "Account, documentation, and system design for this SherpAI deployment.",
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
      <h1>Account and platform reference</h1>
      <p className="page-lede">
        Signed-in identity, where to read full product documentation, and how
        this repository is structured.
      </p>

      <div className="settings-grid">
        <article className="settings-card" aria-labelledby="settings-account">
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

        <article className="settings-card" aria-labelledby="settings-docs">
          <h2 id="settings-docs">Full documentation</h2>
          <p className="settings-note">
            These guides live in the repository. Open them in your editor or on
            GitHub from the project root.
          </p>
          <ul className="settings-doc-list">
            {settingsDocumentation.map((doc) => (
              <li key={doc.path}>
                <strong>{doc.title}</strong>
                <span>{doc.summary}</span>
                <code className="settings-path">{doc.path}</code>
              </li>
            ))}
          </ul>
          <p>
            Architecture overview:{" "}
            <code className="settings-path">
              docs/architecture/SHERPAI_SYSTEM_ARCHITECTURE.md
            </code>
          </p>
        </article>

        <article
          className="settings-card settings-card-wide"
          aria-labelledby="settings-design"
        >
          <h2 id="settings-design">System design</h2>
          <p className="settings-note">
            Summary of how SherpAI is assembled today. For diagrams and
            component status, see{" "}
            <code className="settings-path">
              docs/architecture/SHERPAI_SYSTEM_ARCHITECTURE.md
            </code>
            .
          </p>
          <div className="settings-design-sections">
            {systemDesignSections.map((section) => (
              <section key={section.heading}>
                <h3>{section.heading}</h3>
                <p>{section.body}</p>
              </section>
            ))}
          </div>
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