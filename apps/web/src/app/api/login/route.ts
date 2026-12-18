import { NextResponse } from "next/server";
import {
  accountServiceConfigured,
  admitAccountRequest,
  clearAccountLoginAttempts,
  recordPasswordLogin,
  verifyAccount,
} from "@/lib/accounts.mjs";
import { readAccountForm } from "@/lib/request-body";
import {
  GATE_COOKIE,
  browserPostAllowed,
  gateCookieAttributes,
  issueGateToken,
  requestIsSecure,
  requestOrigin,
  safeNextPath,
} from "@/lib/site-gate.mjs";

const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const origin = requestOrigin(request);
  const json = request.headers.get("accept") === "application/json";
  let next = "/";
  function fail(error: string, status: number) {
    const responseHeaders =
      status === 429 ? { ...headers, "Retry-After": "900" } : headers;
    if (json)
      return NextResponse.json({ error }, { status, headers: responseHeaders });

    const login = new URL("/login", origin);
    login.searchParams.set("error", error);
    if (next !== "/") login.searchParams.set("next", next);
    return NextResponse.redirect(login, {
      status: 303,
      headers: responseHeaders,
    });
  }

  if (!browserPostAllowed(request)) return fail("rejected", 403);

  const { form, status } = await readAccountForm(request);
  if (!form) return fail("invalid", status);
  next = safeNextPath(String(form.get("next") ?? "/"));

  const username = form.get("username");
  const password = form.get("password");
  const identity = typeof username === "string" ? username.trim() : "";
  if (
    !identity ||
    identity.length > 254 ||
    (!identity.includes("@") && identity.length > 32) ||
    typeof password !== "string" ||
    !password ||
    password.length > 200
  )
    return fail("invalid", 400);
  if (!accountServiceConfigured()) return fail("unavailable", 503);

  try {
    if (!(await admitAccountRequest("login", identity)))
      return fail("throttled", 429);
    const verified = await verifyAccount(identity, password);
    if (!verified) return fail("1", 401);
    await clearAccountLoginAttempts(identity);
    await recordPasswordLogin(verified).catch(() => undefined);

    const response = json
      ? NextResponse.json({ next }, { headers })
      : NextResponse.redirect(new URL(next, origin), { status: 303, headers });
    response.cookies.set(
      GATE_COOKIE,
      await issueGateToken(verified),
      gateCookieAttributes(requestIsSecure(request)),
    );
    return response;
  } catch {
    return fail("unavailable", 503);
  }
}
