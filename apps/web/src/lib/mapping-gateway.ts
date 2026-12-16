import type { NextRequest } from "next/server";
import { admitApiRequest } from "./accounts.mjs";
import {
  browserPostAllowed,
  GATE_COOKIE,
  parseGateSession,
} from "./site-gate.mjs";
import { canOperateMapping } from "./mapping-access";
import {
  exceedsDeclaredSize,
  readBoundedBody,
  requestMediaType,
} from "./request-body";

type Product = "geodata" | "mapdiff";
const entity = /^(?!\.{1,2}$)[A-Za-z0-9._~-]{1,200}$/;
const noStore = { "Cache-Control": "private, no-store" };
const unconfigured = "This mapping service is not configured.";
const maxRequestBytes = { geodata: 4_500_000, mapdiff: 16 * 1024 };

function failure(status: number, detail: string) {
  return Response.json({ detail }, { status, headers: noStore });
}

function supported(product: Product, method: string, segments: string[]) {
  if (!segments.every((part) => entity.test(part))) return false;
  const path = segments.join("/");
  if (product === "mapdiff") {
    return method === "GET"
      ? /^(health|models|metrics|proposals|jobs\/[^/]+)$/.test(path)
      : method === "POST" && /^(predict|jobs)$/.test(path);
  }
  if (method === "GET") {
    return (
      /^(health|validations|datasets|ingestions|maps|features|quality\/reports|observations|proposals)$/.test(
        path,
      ) ||
      /^(ingestions|observations|proposals)\/[^/]+$/.test(path) ||
      /^maps\/[^/]+\/(snapshot|versions|compare|history)$/.test(path)
    );
  }
  // Browsers can validate, export, ingest, roll back and review. Only the
  // services may stage a proposal for review.
  return (
    method === "POST" &&
    (path === "validations" ||
      /^validations\/[^/]+\/(confirm|export)$/.test(path) ||
      path === "ingestions" ||
      /^maps\/[^/]+\/rollback$/.test(path) ||
      /^proposals\/[^/]+\/review$/.test(path))
  );
}

function serviceBase(product: Product) {
  const raw =
    product === "geodata"
      ? process.env.SHERPAI_GEODATA_URL
      : process.env.SHERPAI_MAPDIFF_URL;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === "https:" || (url.protocol === "http:" && loopback))
      ? url
      : null;
  } catch {
    return null;
  }
}

// Send only the public status to the first render, never the private endpoint.
export function mappingStartupError(product: Product) {
  return serviceBase(product) && process.env.SHERPAI_MAPPING_TOKEN
    ? null
    : unconfigured;
}

export async function forwardMappingRequest(
  product: Product,
  request: NextRequest,
  context: { params: Promise<{ segments: string[] }> },
) {
  const session = await parseGateSession(
    request.cookies.get(GATE_COOKIE)?.value,
  );
  if (!session) return failure(401, "Sign in required.");
  const { segments } = await context.params;
  if (!supported(product, request.method, segments)) {
    return failure(404, "Unknown mapping endpoint.");
  }
  const write = request.method === "POST";
  if (
    write &&
    (!canOperateMapping(session.username) || !browserPostAllowed(request))
  ) {
    return failure(
      403,
      "A mapping operator session and same-origin request are required.",
    );
  }
  if (write && requestMediaType(request) !== "application/json") {
    return failure(415, "Send the request as application/json.");
  }
  // Reject an impossible envelope without consuming a processing slot.
  // The streaming reader still enforces the actual size after admission.
  if (write && exceedsDeclaredSize(request, maxRequestBytes[product]))
    return failure(413, "Mapping request exceeds the supported size.");
  const base = serviceBase(product);
  const token = process.env.SHERPAI_MAPPING_TOKEN;
  if (!base || !token) return failure(503, unconfigured);

  const url = new URL(`/api/${product}/v1/${segments.join("/")}`, base);
  url.search = request.nextUrl.search;
  try {
    if (write && !(await admitApiRequest(product, session.username))) {
      return Response.json(
        { detail: "Mapping request limit reached. Try again in a minute." },
        { status: 429, headers: { ...noStore, "Retry-After": "60" } },
      );
    }
    const body = write
      ? await readBoundedBody(request, maxRequestBytes[product])
      : undefined;
    if (body === null)
      return failure(413, "Mapping request exceeds the supported size.");
    // Derive the actor from the verified session. Forwarding the caller's
    // headers here would let the browser choose its own audit identity.
    const upstream = await fetch(url, {
      method: request.method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "X-Sherpai-Actor": session.username,
        ...(write ? { "Content-Type": "application/json" } : {}),
      },
      body,
      redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(35_000)]),
      cache: "no-store",
    });
    const type = upstream.headers.get("content-type");
    if (!type?.startsWith("application/json")) {
      await upstream.body?.cancel();
      return failure(502, "Mapping service returned an unexpected response.");
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        ...noStore,
        "Content-Type": "application/json",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return failure(
      timedOut ? 504 : 502,
      timedOut
        ? "The mapping service timed out."
        : "The mapping service is unavailable.",
    );
  }
}
