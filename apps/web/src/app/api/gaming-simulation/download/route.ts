import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { Readable } from "node:stream";

const name = "Ann Arbor.zip";
const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const privacy = {
  "Cache-Control": "private, no-store, no-transform",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};
const missing = () => new Response(null, { status: 404, headers: privacy });

// The site proxy checks the signed-in session before entering this route.
// Next populates x-forwarded-* for direct requests. Reject chains and remote peers.
function permitted(request: Request) {
  const h = request.headers;
  const host = h.get("host") ?? "";
  const site = URL.parse("http://" + host);
  const target = new URL(request.url);
  return (
    process.platform === "darwin" &&
    !process.env.VERCEL &&
    process.env.SHERPAI_DISABLE_GAME !== "1" &&
    /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) &&
    site !== null &&
    target.pathname === "/api/gaming-simulation/download" &&
    !target.search &&
    h.get("sec-fetch-site") === "same-origin" &&
    (!h.has("origin") || h.get("origin") === site.origin) &&
    (!h.has("referer") ||
      URL.parse(h.get("referer")!)?.origin === site.origin) &&
    !h.has("forwarded") &&
    !h.has("via") &&
    !h.has("x-real-ip") &&
    h.get("x-forwarded-host") === host &&
    h.get("x-forwarded-proto") === "http" &&
    h.get("x-forwarded-port") === (site.port || "80") &&
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      h.get("x-forwarded-for") ?? "",
    )
  );
}

async function archiveDirectory() {
  const override = process.env.SHERPAI_GAME_DATA;
  let root = join(
    homedir(),
    "Library/Application Support/SherpAI/Gaming Simulation",
  );
  // A test profile must be isolated. Never fall back to the personal ZIP.
  if (override !== undefined) {
    if (!isAbsolute(override) || resolve(override) !== override) return null;
    const scratch = await realpath(tmpdir());
    if (
      ![scratch, "/private/tmp"].some((dir) => override.startsWith(dir + "/"))
    )
      return null;
    root = override;
  }
  const folder = join(root, "builds");
  return (await realpath(folder)) === folder ? folder : null;
}

async function serve(request: Request) {
  if (!permitted(request)) return missing();
  const folder = await archiveDirectory().catch(() => null);
  if (!folder) return missing();
  const path = join(folder, name);
  const file = await open(path, flags).catch(() => null);
  if (!file) return missing();
  let streaming = false;
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size < 22 || info.nlink !== 1) return missing();
    const sidecar = await open(path + ".sha256", flags);
    let checksum: string;
    try {
      const stat = await sidecar.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 128)
        return missing();
      const text = (await sidecar.readFile("utf8")).trimEnd();
      if (!/^[a-f0-9]{64} [ *]Ann Arbor\.zip$/.test(text)) return missing();
      checksum = text.slice(0, 64);
    } finally {
      await sidecar.close();
    }
    const headers = {
      ...privacy,
      "Content-Type": "application/zip",
      // Next may strip Content-Length on a response with an empty HEAD body.
      "X-Package-Bytes": String(info.size),
      "Content-Length": String(info.size),
      "Content-Disposition": 'attachment; filename="Ann Arbor.zip"',
    };
    if (request.method === "HEAD") return new Response(null, { headers });
    // Verify the exact open descriptor before releasing any bytes. Stream both
    // passes with backpressure, including cancellation when the browser disconnects.
    const hash = createHash("sha256");
    for await (const chunk of file.createReadStream({
      start: 0,
      autoClose: false,
      signal: request.signal,
    })) {
      hash.update(chunk);
    }
    if (
      hash.digest("hex") !== checksum ||
      (await file.stat()).mtimeMs !== info.mtimeMs
    )
      return missing();
    const stream = file.createReadStream({
      start: 0,
      end: info.size - 1,
      signal: request.signal,
    });
    const response = new Response(
      Readable.toWeb(stream, {
        strategy: new ByteLengthQueuingStrategy({ highWaterMark: 256 * 1024 }),
      }) as ReadableStream,
      { headers },
    );
    streaming = true;
    return response;
  } catch {
    return missing();
  } finally {
    if (!streaming) await file.close();
  }
}

export const GET = serve;
export const HEAD = serve;
