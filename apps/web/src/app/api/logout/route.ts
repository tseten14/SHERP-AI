import { NextResponse } from "next/server";
import {
  GATE_COOKIE,
  browserPostAllowed,
  gateCookieAttributes,
  requestOrigin,
} from "@/lib/site-gate.mjs";

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (!browserPostAllowed(request)) {
    return NextResponse.json(
      { detail: "Open SherpAI to sign out." },
      { status: 403, headers },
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
