import { NextResponse } from "next/server";
import { verifyAccount } from "@/lib/accounts.mjs";
import {
  GATE_COOKIE,
  browserPostAllowed,
  gateCookieAttributes,
  issueGateToken,
  requestOrigin,
  safeNextPath,
} from "@/lib/site-gate.mjs";

export async function POST(request: Request) {
  const form = await request.formData();
  const next = safeNextPath(String(form.get("next") ?? "/"));
  const origin = requestOrigin(request);
  const secure = origin.startsWith("https:");
  if (!browserPostAllowed(request)) {
    const login = new URL("/login", origin);
    login.searchParams.set("error", "1");
    if (next !== "/") login.searchParams.set("next", next);
    return NextResponse.redirect(login, 303);
  }
  let username = null;
  try {
    username = await verifyAccount(
      String(form.get("username") ?? ""),
      String(form.get("password") ?? ""),
    );
  } catch {
    const login = new URL("/login", origin);
    login.searchParams.set("error", "unavailable");
    if (next !== "/") login.searchParams.set("next", next);
    return NextResponse.redirect(login, 303);
  }

  if (!username) {
    const login = new URL("/login", origin);
    login.searchParams.set("error", "1");
    if (next !== "/") login.searchParams.set("next", next);
    return NextResponse.redirect(login, 303);
  }

  const response = NextResponse.redirect(new URL(next, origin), 303);
  response.cookies.set(GATE_COOKIE, await issueGateToken(username), {
    ...gateCookieAttributes(secure),
    sameSite: "lax",
  });
  return response;
}
