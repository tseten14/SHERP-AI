import { NextResponse } from "next/server";
import { createAccount } from "@/lib/accounts.mjs";
import {
  GATE_COOKIE,
  browserPostAllowed,
  gateCookieAttributes,
  issueGateToken,
  requestOrigin,
  safeNextPath,
} from "@/lib/site-gate.mjs";

const signupErrors = new Set(["invalid", "short", "mismatch", "taken"]);

export async function POST(request: Request) {
  let next = "/";
  const origin = requestOrigin(request);
  const secure = origin.startsWith("https:");
  const headers = { "Cache-Control": "no-store" };
  const fail = (code: string) => {
    const signup = new URL("/signup", origin);
    signup.searchParams.set("error", code);
    if (next !== "/") signup.searchParams.set("next", next);
    return NextResponse.redirect(signup, { status: 303, headers });
  };
  if (!browserPostAllowed(request)) return fail("rejected");
  const form = await request.formData().catch(() => null);
  if (!form) return fail("invalid");
  next = safeNextPath(String(form.get("next") ?? "/"));
  if (!process.env.SHERPAI_GATE_SECRET) return fail("unavailable");

  let created: Awaited<ReturnType<typeof createAccount>>;
  try {
    created = await createAccount(
      String(form.get("username") ?? ""),
      String(form.get("password") ?? ""),
      String(form.get("confirm") ?? ""),
    );
  } catch {
    return fail("unavailable");
  }

  if (!created.ok) {
    const code = created.error ?? "invalid";
    return fail(signupErrors.has(code) ? code : "invalid");
  }

  try {
    const response = NextResponse.redirect(new URL(next, origin), {
      status: 303,
      headers,
    });
    response.cookies.set(
      GATE_COOKIE,
      await issueGateToken(created.username),
      gateCookieAttributes(secure),
    );
    return response;
  } catch {
    return fail("unavailable");
  }
}
