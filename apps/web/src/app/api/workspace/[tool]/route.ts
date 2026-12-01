import {
  companions,
  companionUrl,
  localhostAlias,
  mountedCompanionPath,
} from "@/lib/companion-apps";

export const dynamic = "force-dynamic";

async function isReady(url: URL, cookie: string | null) {
  try {
    // A mounted tool may answer GET with the app shell, or redirect, while HEAD
    // is unsupported. Either response means the workspace can be opened.
    // Forward the session cookie so the local gate does not treat this probe as signed out.
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      headers: {
        accept: "text/html",
        ...(cookie ? { cookie } : {}),
      },
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    return response.ok || (response.status >= 300 && response.status < 400);
  } catch {
    return false;
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ tool: string }> },
) {
  const { tool } = await context.params;
  const app = companions.find((entry) => entry.id === tool);
  if (!app)
    return Response.json({ error: "Unknown workspace" }, { status: 404 });
  const url = companionUrl(app);
  const mounted = mountedCompanionPath(app);
  const localOrigin = new URL(app.local).origin;
  const probe = mounted
    ? new URL(mounted, process.env.SHERPAI_DEV_ORIGIN)
    : url?.origin === localOrigin
      ? url
      : null;
  // A public companion is opened directly. Probing it from the function can
  // fail on a timeout even when a browser can load the page.
  const ready =
    Boolean(url) &&
    (probe ? await isReady(probe, request.headers.get("cookie")) : true);
  const host = request.headers.get("host") ?? new URL(request.url).host;
  const alias =
    url && /^localhost(?::\d+)?$/i.test(host) && localhostAlias(app, url);
  const localWorkspace = /^(localhost|127\.0\.0\.1)(?::\d+)?$/i.test(host);
  const href = mounted ?? (alias ? alias.href : url?.href);

  return Response.json({
    ready: Boolean(ready),
    href: href ?? null,
    mounted: Boolean(mounted),
    localWorkspace,
  });
}
