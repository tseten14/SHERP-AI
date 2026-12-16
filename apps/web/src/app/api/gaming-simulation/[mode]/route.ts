// The plain Next server uses the dedicated Mac launcher. The custom local
// server mounts the same launcher directly and does not need this bridge.
async function forward(
  request: Request,
  context: RouteContext<"/api/gaming-simulation/[mode]">,
) {
  const { mode } = await context.params;
  const host = request.headers.get("host");
  const fail = (status: number, error: string) =>
    Response.json(
      { error },
      {
        status,
        headers: { "Cache-Control": "no-store" },
      },
    );
  if (
    !host ||
    !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ||
    process.platform !== "darwin" ||
    process.env.VERCEL
  )
    return fail(403, "Launch from SherpAI on the development Mac.");
  if (!["roam", "city", "track"].includes(mode))
    return fail(404, "Unknown world.");
  if (
    request.headers.get("sec-fetch-site") === "cross-site" ||
    (request.method === "POST" &&
      request.headers.get("origin") !== "http://" + host)
  )
    return fail(403, "A same-origin local launch is required.");
  if (
    request.headers.has("transfer-encoding") ||
    Number(request.headers.get("content-length") ?? 0) !== 0
  )
    return fail(413, "Launch requests must be empty.");
  const port = Number(process.env.SHERPAI_GAME_PORT ?? 3267);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    return fail(503, "Check the local launcher port.");
  const origin = "http://127.0.0.1:" + port;
  const headers = new Headers({ Accept: "application/json", Origin: origin });
  for (const name of ["x-game-vehicle", "x-game-graphics", "x-game-action"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const path =
    "/local-games/gaming-simulation" +
    (mode === "roam" ? "/free-roam" : mode === "city" ? "/ann-arbor" : "");
  try {
    const upstream = await fetch(origin + path, {
      method: request.method,
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (upstream.headers.get("content-type")?.includes("application/json"))
      return Response.json(await upstream.json(), {
        status: upstream.status,
        headers: { "Cache-Control": "no-store" },
      });
  } catch {
    /* The separate local launcher may be stopped. */
  }
  return fail(
    503,
    "Start the local SherpAI game launcher on this Mac, then retry.",
  );
}
export const GET = forward;
export const POST = forward;
