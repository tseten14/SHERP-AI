import type { NextRequest } from "next/server";
import { GATE_COOKIE, parseGateSession } from "@/lib/site-gate.mjs";
import { sameMapOrigin } from "@/lib/map/origin";
import { smallJson } from "@/lib/real-estate/enquiry";
import { start, lookup, allowed, available } from "@/lib/real-estate/render";
import { validId } from "@/features/real-estate/model";
import {
  looks,
  motions,
  selectModel,
} from "@/features/real-estate/visualization";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const send = (value: unknown, status = 200) =>
  Response.json(value, { status, headers });
const error = (message: string, status: number) =>
  send({ error: message }, status);

async function handle(req: NextRequest) {
  const user = await parseGateSession(req.cookies.get(GATE_COOKIE)?.value);
  if (!user) return error("Sign in to continue.", 401);
  if (
    req.method !== "GET" &&
    (!sameMapOrigin(req) || req.headers.get("sec-fetch-site") === "cross-site")
  )
    return error("Use the Real Estate workspace.", 403);
  if (req.method === "POST") {
    const data = await smallJson(req);
    if (
      !data ||
      !validId(data.property) ||
      typeof data.photo !== "string" ||
      typeof data.look !== "string" ||
      !Object.hasOwn(looks, data.look) ||
      typeof data.motion !== "string" ||
      !Object.hasOwn(motions, data.motion) ||
      ![2, 4].includes(data.seconds) ||
      !["wide", "tall"].includes(data.aspect) ||
      !["preview", "fine"].includes(data.quality)
    )
      return error("Check your camera settings.", 400);
    if (!(await allowed(data.property, data.photo)))
      return error("Choose a photograph licensed for visualization.", 403);
    const model = selectModel(data.model, data.look, available());
    if (!model) return error("No local model supports those settings.", 503);
    try {
      const { motion, look, seconds, aspect, quality } = data;
      const job = await start(user.username, data.property, data.photo, {
        model,
        motion,
        look,
        seconds,
        aspect,
        quality,
      });
      return job
        ? send(job, job.cached ? 200 : 202)
        : error("The local renderer is busy. Try again shortly.", 429);
    } catch {
      return error("The source image is unavailable.", 422);
    }
  }
  const id = req.nextUrl.searchParams.get("id");
  if (!id && req.method === "GET") return send({ models: available() });
  const record = await lookup(id || "", user.username);
  if (!record) return error("Preview expired. Generate it again.", 404);
  if (req.method === "DELETE" && record.job.state === "running") {
    record.stop.abort();
    record.job.state = "cancelled";
  }
  const asset = req.nextUrl.searchParams.get("asset");
  if (asset && req.method === "GET") {
    const data =
      asset === "video"
        ? record.video
        : asset === "depth"
          ? record.depth
          : asset === "cloud"
            ? record.cloud
            : null;
    if (!data || record.job.state !== "ready")
      return error("Preview unavailable.", 404);
    const type =
      asset === "video"
        ? "video/mp4"
        : asset === "cloud"
          ? "application/octet-stream"
          : "image/png";
    const range = req.headers.get("range")?.match(/^bytes=(\d+)-(\d*)$/);
    const first = range ? Number(range[1]) : 0,
      last = range?.[2]
        ? Math.min(Number(range[2]), data.length - 1)
        : data.length - 1;
    if (first > last)
      return new Response(null, {
        status: 416,
        headers: { ...headers, "Content-Range": "bytes */" + data.length },
      });
    return new Response(new Uint8Array(data.subarray(first, last + 1)), {
      status: range ? 206 : 200,
      headers: {
        ...headers,
        "Content-Type": type,
        "Accept-Ranges": "bytes",
        "Content-Length": String(last - first + 1),
        ...(range && {
          "Content-Range": "bytes " + first + "-" + last + "/" + data.length,
        }),
      },
    });
  }
  return send(record.job);
}
export const GET = handle;
export const POST = handle;
export const DELETE = handle;
