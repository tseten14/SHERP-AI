import { NextResponse } from "next/server";
import {
  accountServiceConfigured,
  admitAccountRequest,
  clearAccountLoginAttempts,
  verifyAccount,
} from "@/lib/accounts.mjs";
import { readAccountForm } from "@/lib/request-body";
import {
  GATE_COOKIE,
  browserPostAllowed,
  gateCookieAttributes,
  issueGateToken,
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
  if (
    typeof username !== "string" ||
    !username.trim() ||
    username.trim().length > 32 ||
    typeof password !== "string" ||
    !password ||
    password.length > 200
  )
    return fail("invalid", 400);
  if (!accountServiceConfigured()) return fail("unavailable", 503);

  try {
    if (!(await admitAccountRequest("login", username)))
      return fail("throttled", 429);
    const verified = await verifyAccount(username, password);
    if (!verified) return fail("1", 401);
    await clearAccountLoginAttempts(verified);

    const response = json
      ? NextResponse.json({ next }, { headers })
      : NextResponse.redirect(new URL(next, origin), { status: 303, headers });
    response.cookies.set(
      GATE_COOKIE,
      await issueGateToken(verified),
      gateCookieAttributes(origin.startsWith("https:")),
    );
    return response;
  } catch {
    return fail("unavailable", 503);
  }
}
