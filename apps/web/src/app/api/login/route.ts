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

const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const origin = requestOrigin(request);
  const json = request.headers.get("accept") === "application/json";
  let next = "/";
  function fail(error: string, status: number) {
    if (json) return NextResponse.json({ error }, { status, headers });

    const login = new URL("/login", origin);
    login.searchParams.set("error", error);
    if (next !== "/") login.searchParams.set("next", next);
    return NextResponse.redirect(login, { status: 303, headers });
  }

  if (!browserPostAllowed(request)) return fail("rejected", 403);

  const form = await request.formData().catch(() => null);
  if (!form) return fail("invalid", 400);
  next = safeNextPath(String(form.get("next") ?? "/"));

  const username = form.get("username");
  const password = form.get("password");
  if (
    typeof username !== "string" ||
    !username.trim() ||
    typeof password !== "string" ||
    !password
  )
    return fail("invalid", 400);
  if (!process.env.SHERPAI_GATE_SECRET) return fail("unavailable", 503);

  try {
    const verified = await verifyAccount(username, password);
    if (!verified) return fail("1", 401);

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
