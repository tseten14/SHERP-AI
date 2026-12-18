import { NextResponse } from "next/server";
import { accountServiceConfigured, loginWithGoogle } from "@/lib/accounts.mjs";
import {
  GOOGLE_STATE_COOKIE,
  googleLoginConfigured,
  googleProfile,
  googleStateMatches,
} from "@/lib/google-login.mjs";
import {
  GATE_COOKIE,
  gateCookieAttributes,
  issueGateToken,
  readCookie,
  requestIsSecure,
  requestOrigin,
  safeNextPath,
} from "@/lib/site-gate.mjs";

function loginRedirect(request: Request, origin: string, error: string, next = "/") {
  const login = new URL("/login", origin);
  login.searchParams.set("error", error);
  if (next !== "/") login.searchParams.set("next", next);
  const response = NextResponse.redirect(login);
  response.cookies.set(GOOGLE_STATE_COOKIE, "", {
    ...gateCookieAttributes(requestIsSecure(request)),
    maxAge: 0,
  });
  return response;
}

export async function GET(request: Request) {
  const origin = requestOrigin(request);
  const url = new URL(request.url);
  const saved = readCookie(
    request.headers.get("cookie") ?? "",
    GOOGLE_STATE_COOKIE,
  );
  const [state, mac, encodedNext] = saved.split("~");
  const next = safeNextPath(decodeURIComponent(encodedNext ?? ""));
  if (
    !googleLoginConfigured() ||
    !accountServiceConfigured() ||
    !url.searchParams.get("code") ||
    url.searchParams.get("state") !== state ||
    !googleStateMatches(state, mac)
  )
    return loginRedirect(request, origin, "google", next);

  try {
    const profile = await googleProfile(url.searchParams.get("code"), origin);
    const username = profile ? await loginWithGoogle(profile) : null;
    if (!username) return loginRedirect(request, origin, "google", next);
    const response = NextResponse.redirect(new URL(next, origin));
    response.cookies.set(GOOGLE_STATE_COOKIE, "", {
      ...gateCookieAttributes(requestIsSecure(request)),
      maxAge: 0,
    });
    response.cookies.set(
      GATE_COOKIE,
      await issueGateToken(username),
      gateCookieAttributes(requestIsSecure(request)),
    );
    return response;
  } catch {
    return loginRedirect(request, origin, "google", next);
  }
}
