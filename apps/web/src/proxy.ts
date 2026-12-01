import { NextResponse, type NextRequest } from "next/server";
import { GATE_COOKIE, gateTokenValid } from "@/lib/site-gate.mjs";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/api/login" ||
    pathname === "/api/signup"
  )
    return NextResponse.next();

  const signedIn = await gateTokenValid(request.cookies.get(GATE_COOKIE)?.value);
  if (signedIn) return NextResponse.next();

  if (
    pathname.startsWith("/api/") ||
    (request.method !== "GET" && request.method !== "HEAD")
  )
    return NextResponse.json({ detail: "Sign in required." }, { status: 401 });

  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  const next = `${pathname}${request.nextUrl.search}`;
  if (next !== "/") login.searchParams.set("next", next);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
