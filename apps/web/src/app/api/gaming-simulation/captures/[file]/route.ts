import { open } from "node:fs/promises";
import { constants } from "node:fs";
import { capturePath } from "@/app/gaming-simulation/captures";

export async function GET(
  request: Request,
  context: RouteContext<"/api/gaming-simulation/captures/[file]">,
) {
  const path = capturePath((await context.params).file);
  if (
    !path ||
    process.env.VERCEL ||
    !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.get("host") ?? "")
  )
    return new Response(null, { status: 404 });
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > 2_000_000)
        return new Response(null, { status: 404 });
      const bytes = await file.readFile();
      if (
        bytes.toString("ascii", 0, 4) !== "RIFF" ||
        bytes.toString("ascii", 8, 12) !== "WEBP"
      )
        return new Response(null, { status: 415 });
      return new Response(new Uint8Array(bytes), {
        headers: {
          "Content-Type": "image/webp",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-cache",
        },
      });
    } finally {
      await file.close();
    }
  } catch {
    return new Response(null, { status: 404 });
  }
}
