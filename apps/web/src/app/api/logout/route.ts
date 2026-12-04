import { NextResponse } from "next/server";
import {
  GATE_COOKIE,
  browserPostAllowed,
  gateCookieAttributes,
  requestOrigin,
  revokeGateToken,
} from "@/lib/site-gate.mjs";
import type { NextRequest } from "next/server";

export async function POST(request: NextRequest) {
  const headers = { "Cache-Control": "no-store" };
  if (!browserPostAllowed(request)) {
    return NextResponse.json(
      { detail: "Open SherpAI to sign out." },
      { status: 403, headers },
    );
  }

  try {
    await revokeGateToken(request.cookies.get(GATE_COOKIE)?.value);
  } catch {
    return NextResponse.json(
      { detail: "Sign-out is temporarily unavailable. Try again." },
      { status: 503, headers },
    );
  }

  const origin = requestOrigin(request);
  const response = NextResponse.redirect(new URL("/login", origin), {
    status: 303,
    headers,
  });
  response.cookies.set(GATE_COOKIE, "", {
    ...gateCookieAttributes(origin.startsWith("https:")),
    maxAge: 0,
  });
  return response;
}
