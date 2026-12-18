import { NextResponse } from "next/server";
import { accountServiceConfigured } from "@/lib/accounts.mjs";
import {
  GOOGLE_STATE_COOKIE,
  googleAuthUrl,
  googleLoginConfigured,
  googleStateCookie,
  newGoogleState,
} from "@/lib/google-login.mjs";
import {
  gateCookieAttributes,
  requestIsSecure,
  requestOrigin,
  safeNextPath,
} from "@/lib/site-gate.mjs";

export async function GET(request: Request) {
  const origin = requestOrigin(request);
  const next = safeNextPath(new URL(request.url).searchParams.get("next") ?? "/");
  if (!googleLoginConfigured() || !accountServiceConfigured()) {
    const login = new URL("/login", origin);
    login.searchParams.set(
      "error",
      googleLoginConfigured() ? "google" : "google-setup",
    );
    if (next !== "/") login.searchParams.set("next", next);
    return NextResponse.redirect(login);
  }
  const state = newGoogleState();
  const response = NextResponse.redirect(googleAuthUrl(origin, state));
  response.cookies.set(
    GOOGLE_STATE_COOKIE,
    `${state}~${googleStateCookie(state)}~${encodeURIComponent(next)}`,
    { ...gateCookieAttributes(requestIsSecure(request)), maxAge: 600 },
  );
  return response;
}
