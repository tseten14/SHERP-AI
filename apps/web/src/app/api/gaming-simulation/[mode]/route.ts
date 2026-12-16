// The plain Next server uses the dedicated Mac launcher. The custom local
// server mounts the same launcher directly and does not need this bridge.
async function forward(
  request: Request,
  context: { params: Promise<{ mode: string }> },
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
    process.env.SHERPAI_DISABLE_GAME === "1" ||
    process.env.VERCEL
  )
    return fail(403, "Launch from SherpAI on the development Mac.");
  if (!["roam", "city", "track"].includes(mode))
    return fail(404, "Unknown world.");
  if (
    request.headers.get("sec-fetch-site") === "cross-site" ||
    request.headers.has("forwarded") ||
    request.headers.has("via") ||
    request.headers.has("x-real-ip") ||
    request.headers.get("x-forwarded-host") !== host ||
    request.headers.get("x-forwarded-proto") !== "http" ||
    !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      request.headers.get("x-forwarded-for") ?? "",
    ) ||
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
  for (const name of [
    "x-game-vehicle",
    "x-game-graphics",
    "x-game-action",
    "x-game-theme",
    "x-game-token",
    "x-game-input",
  ]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const path =
    "/local-games/gaming-simulation" +
    (mode === "roam" ? "/free-roam" : mode === "city" ? "/ann-arbor" : "");
  const action = headers.get("x-game-action");
  const deadline = new AbortController();
  const timer = setTimeout(
    () => deadline.abort(),
    action === "play" ? 15000 : 4000,
  );
  try {
    const upstream = await fetch(origin + path, {
      method: request.method,
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([request.signal, deadline.signal]),
    });
    if (
      action === "frames" &&
      upstream.ok &&
      upstream.body &&
      upstream.headers.get("content-type") === "application/octet-stream"
    ) {
      // Keep the original Request alive for the stream's lifetime. Its abort
      // signal can otherwise be collected before a disconnected tab cancels.
      const stream = upstream.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            request.signal.throwIfAborted();
            controller.enqueue(chunk);
          },
        }),
      );
      return new Response(stream, {
        headers: {
          "Content-Type": "application/octet-stream",
          "Cache-Control": "private, no-store, no-transform",
          "Cross-Origin-Resource-Policy": "same-origin",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (action === "input") {
      await upstream.body?.cancel();
      return new Response(null, {
        status: upstream.status,
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (upstream.headers.get("content-type")?.includes("application/json"))
      return Response.json(await upstream.json(), {
        status: upstream.status,
        headers: { "Cache-Control": "no-store" },
      });
  } catch {
    /* The separate local launcher may be stopped. */
  } finally {
    clearTimeout(timer);
  }
  return fail(
    503,
    "Start the local SherpAI game launcher on this Mac, then retry.",
  );
}
export const GET = forward;
export const POST = forward;
