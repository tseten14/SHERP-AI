export const GATE_COOKIE = "sherpai_gate";

const WEEK_SECONDS = 7 * 24 * 60 * 60;

const textEncoder = new TextEncoder();

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decodeBase64Url(value) {
  const base = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base + "=".repeat((4 - (base.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function safeEqual(left, right) {
  const length = Math.max(left.length, right.length);
  let difference = left.length === right.length ? 0 : 1;
  for (let index = 0; index < length; index += 1)
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  return difference === 0;
}

function gateSecret() {
  return process.env.SHERPAI_GATE_SECRET ?? "";
}

async function hmac(message) {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(gateSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", key, textEncoder.encode(message)),
  );
}

export async function issueGateToken(username) {
  const expiresAt = Date.now() + WEEK_SECONDS * 1000;
  const body = `${username}.${expiresAt}`;
  const signature = encodeBase64Url(await hmac(body));
  return `${body}.${signature}`;
}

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

/** @returns {{ username: string, expiresAt: number } | null} */
export async function parseGateSession(token) {
  if (!gateSecret() || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [username, expiresAt, signature] = parts;
  if (!/^[a-z0-9_]{3,32}$/.test(username)) return null;
  if (!/^\d+$/.test(expiresAt) || Number(expiresAt) < Date.now()) return null;
  let provided;
  try {
    provided = decodeBase64Url(signature);
  } catch {
    return null;
  }
  if (!safeEqual(provided, await hmac(`${username}.${expiresAt}`))) return null;
  return { username, expiresAt: Number(expiresAt) };
}

export function readCookie(header, name) {
  if (!header) return "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    return decodeURIComponent(part.slice(separator + 1).trim());
  }
  return "";
}

export function requestOrigin(request) {
  const url = new URL(request.url);
  const host = request.headers.get("host");
  if (!host) return url.origin;
  const forwarded = request.headers.get("x-forwarded-proto");
  const protocol = forwarded || url.protocol.replace(":", "");
  return `${protocol}://${host}`;
}

export function browserPostAllowed(request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const actual = new URL(origin);
    const expected = new URL(requestOrigin(request));
    return actual.protocol === expected.protocol && actual.host === expected.host;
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
    path === "/login" ||
    path.startsWith("/login/") ||
    path === "/signup" ||
    path.startsWith("/signup/")
  )
    return "/";
  return `${path}${url.search}`;
}
