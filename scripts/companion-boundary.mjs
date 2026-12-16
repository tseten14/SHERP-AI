import { GATE_COOKIE } from "../apps/web/src/lib/site-gate.mjs";

// Service-specific credentials are added back only when launching their owner.
export function companionEnvironment(source) {
  const env = { ...source };
  for (const key of Object.keys(env)) {
    if (
      key.startsWith("SHERPAI_GATE_") ||
      key.startsWith("SHERPAI_ACCOUNTS_") ||
      key.startsWith("SHERPAI_REAL_ESTATE_") ||
      [
        "OPENAI_API_KEY",
        "SHERPAI_MAPPING_TOKEN",
        "SHERPAI_GEODATA_DATABASE_URL",
        "SHERPAI_GEODATA_TEST_DATABASE_URL",
        "MAP_DATABASE_URL",
        "MAP_PIPELINE_DATABASE_URL",
        "MAP_DETECT_TOKEN",
        "MAP_MAPILLARY_TOKEN",
        "UM_MAGIC_BUS_API_KEY",
      ].includes(key)
    )
      delete env[key];
  }
  return env;
}

function isGateCookie(pair) {
  return pair.split("=", 1)[0].trim() === GATE_COOKIE;
}

// The host has already authenticated the request. Preserve tool cookies such
// as Traffic Contacts' own Express session in both Node header views.
export function stripHostCookie(req) {
  if (!req.headers.cookie) return;
  const remaining = req.headers.cookie
    .split(";")
    .map((part) => part.trim())
    .filter((pair) => pair && !isGateCookie(pair))
    .join("; ");
  if (remaining) req.headers.cookie = remaining;
  else delete req.headers.cookie;

  // Keep the raw header count intact for Node's lazy headersDistinct getter.
  let first = true;
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    if (req.rawHeaders[i].toLowerCase() !== "cookie") continue;
    req.rawHeaders[i + 1] = first ? remaining : "";
    first = false;
  }
  if (remaining) req.headersDistinct.cookie = [remaining];
  else delete req.headersDistinct.cookie;
}

// A mounted service may set cookies for its own paths. Drop attempts to
// replace the site session, and scope explicit root paths to this tool's API.
export function mountedCookies(cookies, mount) {
  return cookies
    .filter((cookie) => !isGateCookie(cookie))
    .map((cookie) =>
      cookie.replace(
        /(;\s*Path=)\/([^;]*)/i,
        (_, attribute, path) => attribute + mount + (path || "api"),
      ),
    );
}

// Pausing a socket alone cannot stop the next upgrade listener from replying.
// Dispatch to Vite only after the host has verified the session.
export async function authorizeUpgrade(req, socket, authorize, dispatch) {
  socket.pause();
  try {
    const authorized = authorize(req);
    stripHostCookie(req);
    if (!(await authorized) || socket.destroyed) return socket.destroy();
    dispatch();
    if (!socket.destroyed) socket.resume();
  } catch {
    socket.destroy();
  }
}
