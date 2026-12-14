import { NextResponse } from "next/server";
import {
  accountServiceConfigured,
  admitAccountRequest,
  createAccount,
  registrationOpen,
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
  if (!registrationOpen())
    return NextResponse.json(
      { detail: "Self-registration is closed." },
      { status: 403, headers },
    );
  const { form } = await readAccountForm(request);
  if (!form) return fail("invalid");
  next = safeNextPath(String(form.get("next") ?? "/"));
  if (!accountServiceConfigured()) return fail("unavailable");

  let created: Awaited<ReturnType<typeof createAccount>>;
  try {
    if (!(await admitAccountRequest("signup"))) return fail("throttled");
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
