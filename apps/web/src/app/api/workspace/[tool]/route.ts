import {
  companions,
  companionUrl,
  localhostAlias,
  mountedCompanionPath,
} from "@/lib/companion-apps";
import { geoVideoReady } from "@/lib/geo-video-readiness.mjs";
import { GATE_COOKIE } from "@/lib/site-gate.mjs";
import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

async function isReady(url: URL, session?: string) {
  try {
    // A mounted tool may answer GET with the app shell, or redirect, while HEAD
    // is unsupported. Either response means the workspace can be opened.
    // The same-origin development mount uses the site gate.
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      headers: {
        accept: "text/html",
        ...(session
          ? { cookie: `${GATE_COOKIE}=${encodeURIComponent(session)}` }
          : {}),
      },
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    void response.body?.cancel().catch(() => undefined);
    return response.ok || (response.status >= 300 && response.status < 400);
  } catch {
    return false;
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ tool: string }> },
) {
  const { tool } = await context.params;
  const app = companions.find((entry) => entry.id === tool);
  if (!app)
    return Response.json(
      { error: "Unknown workspace" },
      { status: 404, headers },
    );
  const url = companionUrl(app);
  const mounted = mountedCompanionPath(app);
  const localOrigin = new URL(app.local).origin;
  // Only the development gateway needs the session cookie for its probe.
  // Direct loopback probes must keep the host session private.
  const probe = mounted
    ? new URL(mounted, process.env.SHERPAI_DEV_ORIGIN)
    : url?.origin === localOrigin
      ? url
      : null;
  // A public companion is opened directly. Probing it from the function can
  // fail on a timeout even when a browser can load the page.
  const ready =
    Boolean(url) &&
    (probe
      ? app.id === "geo-video"
        ? await geoVideoReady(probe)
        : await isReady(
            probe,
            mounted ? request.cookies.get(GATE_COOKIE)?.value : undefined,
          )
      : true);
  const host = request.headers.get("host") ?? new URL(request.url).host;
  const alias =
    url && /^127\.0\.0\.1(?::\d+)?$/.test(host) && localhostAlias(app, url);
  const localWorkspace = /^(localhost|127\.0\.0\.1)(?::\d+)?$/i.test(host);
  const href = mounted ?? (alias ? alias.href : url?.href);

  return Response.json(
    {
      ready: Boolean(ready),
      href: href ?? null,
      mounted: Boolean(mounted),
      localWorkspace,
    },
    { headers },
  );
}
