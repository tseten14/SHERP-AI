import { NextResponse } from "next/server";
import {
  GATE_COOKIE,
  gateCookieAttributes,
  requestOrigin,
} from "@/lib/site-gate.mjs";

export async function POST(request: Request) {
  const origin = requestOrigin(request);
  const secure = origin.startsWith("https:");
  const response = NextResponse.redirect(new URL("/login", origin), 303);
  response.cookies.set(GATE_COOKIE, "", {
    ...gateCookieAttributes(secure),
    sameSite: "lax",
    maxAge: 0,
  });
  return response;
}
