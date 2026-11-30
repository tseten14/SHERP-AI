import { notFound } from "next/navigation";
import { headers } from "next/headers";
import {
  companions,
  companionUrl,
  localhostAlias,
  mountedCompanionPath,
} from "@/lib/companion-apps";
import { pageMetadata } from "@/lib/site";
import { RetryLocalService } from "./retry-local-service";
import "./workspace.css";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ tool: string }> };

async function findTool({ params }: Props) {
  const { tool } = await params;
  const app = companions.find(({ id }) => id === tool);
  if (!app) notFound();
  return app;
}

export async function generateMetadata(props: Props) {
  const app = await findTool(props);
  return pageMetadata(
    app.href,
    app.label,
    `Open ${app.label} in the SherpAI workspace.`,
    { noIndex: true },
  );
}

async function isReady(url: URL) {
  try {
    // Keep navigation available while a local model is processing another request.
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(2000),
      cache: "no-store",
    });
    return response.ok;
  } catch {
    return false;
  }
}

export default async function ToolPage(props: Props) {
  const app = await findTool(props);
  const url = companionUrl(app);
  const mounted = mountedCompanionPath(app);
  const probe = mounted
    ? new URL(mounted, process.env.SHERPAI_DEV_ORIGIN)
    : url?.origin === new URL(app.local).origin
      ? url
      : null;
  const ready = url && (!probe || (await isReady(probe)));
  const host = (await headers()).get("host") ?? "";
  const alias =
    url && /^localhost(?::\d+)?$/i.test(host) && localhostAlias(app, url);
  const localWorkspace = /^(localhost|127\.0\.0\.1)(?::\d+)?$/i.test(host);
  const href = mounted ?? (alias ? alias.href : url?.href);

  return (
    <section className="companion-workspace" aria-labelledby="workspace-title">
      <div className="workspace-toolbar sherp-bar">
        <h1 id="workspace-title">{app.label}</h1>
        <nav aria-label="Project workspace">
          <a href="/map" className="sherp-nav-link">
            Map
          </a>
          <a href="/maps/realworld-simulation" className="sherp-nav-link">
            RealWorld Simulation
          </a>
          {companions.map((tool) => (
            <a
              key={tool.id}
              className="sherp-nav-link"
              href={tool.href}
              aria-current={tool.id === app.id ? "page" : undefined}
            >
              {tool.label}
            </a>
          ))}
        </nav>
      </div>
      {ready ? (
        <iframe
          className="workspace-frame"
          src={href}
          title={app.label}
          referrerPolicy="strict-origin"
          allow={
            "geolocation" in app
              ? "geolocation; clipboard-write"
              : "clipboard-write"
          }
        />
      ) : (
        <div className="workspace-unavailable">
          {url && localWorkspace && <RetryLocalService />}
          <h2>
            {url ? "Local service unavailable" : "Invalid project address"}
          </h2>
          {url ? (
            <p>
              {mounted
                ? "This tool may still be starting. Check the development terminal if it stays unavailable."
                : localWorkspace
                  ? "To start this tool separately, run this command from the SherpAI repository."
                  : "This workspace needs a hosted address for the project."}
              {localWorkspace && !mounted && (
                <code>npm run dev:companions -- {app.launcher}</code>
              )}
            </p>
          ) : (
            <p>Set a valid HTTP or HTTPS address for this project.</p>
          )}
          <a className="button" href={app.href}>
            Try again
          </a>
        </div>
      )}
    </section>
  );
}
