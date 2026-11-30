import {
  companions,
  companionUrl,
  localhostAlias,
  mountedCompanionPath,
} from "@/lib/companion-apps";

export const dynamic = "force-dynamic";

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
  const probe = mounted
    ? new URL(mounted, process.env.SHERPAI_DEV_ORIGIN)
    : url?.origin === new URL(app.local).origin
      ? url
      : null;
  const ready = url && (!probe || (await isReady(probe)));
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
