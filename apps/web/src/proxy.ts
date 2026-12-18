import { NextResponse, type NextRequest } from "next/server";
import { GATE_COOKIE, gateTokenValid } from "@/lib/site-gate.mjs";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Check the local launcher before sign-in. World Simulation embeds
  // /gaming-simulation/index.html, so gating the whole prefix would hide it too.
  if (
    (pathname === "/gaming-simulation" ||
      pathname.startsWith("/gaming-preview/") ||
      pathname.startsWith("/api/gaming-simulation/")) &&
    (process.env.NEXT_PUBLIC_SHERPAI_LOCAL_GAME !== "1" ||
      process.env.VERCEL ||
      process.env.SHERPAI_DISABLE_GAME === "1" ||
      !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(
        request.headers.get("host") ?? "",
      ))
  )
    return new NextResponse(null, { status: 404 });
  if (
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/api/login" ||
    pathname.startsWith("/api/login/") ||
    pathname === "/api/signup" ||
    pathname === "/api/logout" ||
    // Signed-out playback needs the film, its poster and its captions.
    pathname === "/film/physical-world.mp4" ||
    pathname === "/film/physical-world.webp" ||
    pathname === "/film/physical-world-preview.webp" ||
    pathname === "/film/physical-world-preview-2x.webp" ||
    pathname === "/film/physical-world.vtt" ||
    pathname === "/art/ann-arbor-inventory.webp"
  )
    return NextResponse.next();

  const signedIn = await gateTokenValid(
    request.cookies.get(GATE_COOKIE)?.value,
  );
  if (signedIn) {
    const response = NextResponse.next();
    const acceptsHtml = request.headers.get("accept")?.includes("text/html");
    if (acceptsHtml) response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  // API clients and form submissions need a status code instead of login HTML.
  if (
    pathname.startsWith("/api/") ||
    (request.method !== "GET" && request.method !== "HEAD")
  )
    return NextResponse.json(
      { detail: "Sign in required." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );

  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  const next = `${pathname}${request.nextUrl.search}`;
  if (next !== "/") login.searchParams.set("next", next);
  return NextResponse.redirect(login, {
    headers: { "Cache-Control": "no-store" },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
