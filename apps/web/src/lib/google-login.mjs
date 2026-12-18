import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const GOOGLE_STATE_COOKIE = "sherpai_google_state";

export function googleLoginConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function googleRedirectUri(origin) {
  return `${origin}/api/login/google/callback`;
}

export function newGoogleState() {
  return randomBytes(24).toString("base64url");
}

function stateMac(state) {
  const secret = process.env.SHERPAI_GATE_SECRET;
  return secret
    ? createHmac("sha256", secret).update(state).digest("base64url")
    : "";
}

export function googleStateCookie(state) {
  return stateMac(state);
}

export function googleStateMatches(state, mac) {
  const actual = Buffer.from(stateMac(state));
  const expected = Buffer.from(String(mac ?? ""));
  return (
    actual.length > 0 &&
    actual.length === expected.length &&
    timingSafeEqual(actual, expected)
  );
}

export function googleAuthUrl(origin, state) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID ?? "");
  url.searchParams.set("redirect_uri", googleRedirectUri(origin));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  return url;
}

export async function googleProfile(code, origin) {
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: googleRedirectUri(origin),
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokenResponse.ok) return null;
  const token = await tokenResponse.json();
  if (!token.access_token) return null;
  const profileResponse = await fetch(
    "https://openidconnect.googleapis.com/v1/userinfo",
    {
      headers: { Authorization: `Bearer ${token.access_token}` },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!profileResponse.ok) return null;
  const profile = await profileResponse.json();
  return {
    sub: profile.sub,
    email: profile.email,
    emailVerified: profile.email_verified === true,
    name: profile.name || "",
  };
}
