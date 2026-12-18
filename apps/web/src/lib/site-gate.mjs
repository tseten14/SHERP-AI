import {
  createGateSession,
  deleteGateSession,
  readGateSession,
} from "./accounts.mjs";

export const GATE_COOKIE = "sherpai_gate";

const WEEK_SECONDS = 7 * 24 * 60 * 60;

export function issueGateToken(username) {
  return createGateSession(username, Date.now() + WEEK_SECONDS * 1000);
}

export const revokeGateToken = deleteGateSession;

/** @returns {{httpOnly: true, sameSite: "lax", path: "/", maxAge: number, secure: boolean}} */
export function gateCookieAttributes(secure) {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: WEEK_SECONDS,
    secure: Boolean(secure),
  };
}

export async function gateTokenValid(token) {
  return Boolean(await parseGateSession(token));
}

/** @returns {Promise<{ username: string, expiresAt: number } | null>} */
export async function parseGateSession(token) {
  try {
    return await readGateSession(token);
  } catch {
    return null;
  }
}

export function readCookie(header, name) {
  if (!header) return "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return "";
    }
  }
  return "";
}

export function requestOrigin(request) {
  const url = new URL(request.url);
  const configured = URL.parse(process.env.SHERPAI_PUBLIC_ORIGIN ?? "");
  if (
    configured &&
    ["http:", "https:"].includes(configured.protocol) &&
    !configured.username &&
    !configured.password &&
    configured.pathname === "/" &&
    !configured.search &&
    !configured.hash
  )
    return configured.origin;

  const host = request.headers.get("host");
  if (!host || !/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d{1,5})?$/i.test(host))
    return url.origin;
  const forwarded = request.headers.get("x-forwarded-proto");
  const protocol =
    forwarded === "https" || forwarded === "http"
      ? `${forwarded}:`
      : url.protocol;
  return URL.parse(`${protocol}//${host}`)?.origin ?? url.origin;
}

export function requestIsSecure(request) {
  const forwarded = request.headers.get("x-forwarded-proto");
  if (forwarded === "https") return true;
  if (forwarded === "http") return false;
  return requestOrigin(request).startsWith("https:");
}

function requestHosts(request) {
  return [request.headers.get("x-forwarded-host"), request.headers.get("host")]
    .filter(Boolean)
    .flatMap((value) => value.split(","))
    .map((value) => value.trim().replace(/:\d+$/, ""))
    .filter(Boolean);
}

export function browserPostAllowed(request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return false;
  const origin = request.headers.get("origin");
  // A normal form on this site is same-origin. The configured public origin
  // can name a different host than the one the browser has open.
  if (!origin || origin === "null") return true;
  if (site === "same-origin" || site === "same-site") return true;
  try {
    const actual = new URL(origin);
    const expected = new URL(requestOrigin(request));
    if (actual.origin === expected.origin) return true;
    return requestHosts(request).includes(actual.host);
  } catch {
    return false;
  }
}

export function safeNextPath(value) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  )
    return "/";
  let url;
  try {
    url = new URL(value, "http://127.0.0.1");
  } catch {
    return "/";
  }
  const path = url.pathname;
  if (
    url.origin !== "http://127.0.0.1" ||
    path.startsWith("//") ||
    path === "/login" ||
    path.startsWith("/login/") ||
    path === "/signup" ||
    path.startsWith("/signup/")
  )
    return "/";
  return `${path}${url.search}`;
}
