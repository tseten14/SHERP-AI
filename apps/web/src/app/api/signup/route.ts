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
  const form = await request.formData();
  const next = safeNextPath(String(form.get("next") ?? "/"));
  const origin = requestOrigin(request);
  const secure = origin.startsWith("https:");
  const fail = (code: string) => {
    const signup = new URL("/signup", origin);
    signup.searchParams.set("error", code);
    if (next !== "/") signup.searchParams.set("next", next);
    return NextResponse.redirect(signup, 303);
  };
  if (!browserPostAllowed(request)) return fail("rejected");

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

  const response = NextResponse.redirect(new URL(next, origin), 303);
  response.cookies.set(GATE_COOKIE, await issueGateToken(created.username), {
    ...gateCookieAttributes(secure),
    sameSite: "lax",
  });
  return response;
}
