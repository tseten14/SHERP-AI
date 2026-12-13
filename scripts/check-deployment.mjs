import { pathToFileURL } from "node:url";
import { GATE_COOKIE } from "../apps/web/src/lib/site-gate.mjs";

const timeoutMs = 40_000;
const maxHealthBytes = 16 * 1024;
const services = ["geodata", "mapdiff"];
const sessionPattern = /^[A-Za-z0-9_-]{43}$/;
const knownServiceErrors = new Set([
  "schema_unavailable",
  "spark_unavailable",
  "storage_unavailable",
  "storage_unconfigured",
]);

function managedOrigin(value) {
  const url = URL.parse(value ?? "");
  return url?.protocol === "https:" && url.href === url.origin + "/"
    ? url.origin
    : null;
}

function upstreamUrl(value) {
  const url = URL.parse(value);
  return Boolean(
    url &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    (url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))),
  );
}

function settings(env, schema) {
  const checks = Object.fromEntries(
    Object.entries(schema).map(([name, validate]) => {
      const value = env[name];
      return [
        name,
        !value?.trim() ? "missing" : validate(value) ? "present" : "invalid",
      ];
    }),
  );
  return {
    status: Object.values(checks).every((value) => value === "present")
      ? "configured"
      : "configuration_incomplete",
    checks,
  };
}

export function checkConfiguration(env) {
  const present = () => true;
  return {
    mode: "configuration",
    frontend: settings(env, {
      SHERPAI_PUBLIC_ORIGIN: managedOrigin,
      SHERPAI_GATE_SECRET: present,
      SHERPAI_ACCOUNTS_DB: present,
    }),
    mapping: settings(env, {
      SHERPAI_GEODATA_URL: upstreamUrl,
      SHERPAI_MAPDIFF_URL: upstreamUrl,
      SHERPAI_MAPPING_TOKEN: present,
    }),
  };
}

async function readBody(response, type, limit) {
  if (
    response.headers
      .get("content-type")
      ?.split(";", 1)[0]
      .trim()
      .toLowerCase() !== type ||
    !response.body ||
    Number(response.headers.get("content-length")) > limit
  ) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, size).toString("utf8");
  } finally {
    reader.releaseLock();
  }
}

async function probe(fetcher, origin, path, accept, session) {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetcher(new URL(path, origin), {
      method: "GET",
      headers: {
        accept,
        ...(session ? { cookie: `${GATE_COOKIE}=${session}` } : {}),
      },
      redirect: "manual",
      cache: "no-store",
      signal,
    });
    const httpStatus = response.status;
    if (httpStatus >= 300 && httpStatus < 400) {
      await response.body?.cancel();
      return { status: "unexpected_redirect", httpStatus };
    }
    if (accept === "text/html") {
      const page = await readBody(response, accept, 512 * 1024);
      let status = "unexpected_response";
      if (httpStatus === 200 && page) {
        if (page.includes("Workspace temporarily unavailable"))
          status = "accounts_unavailable";
        else if (/<form\b[^>]*\saction="\/api\/login"/i.test(page))
          status = "reachable";
      }
      return { status, httpStatus };
    }
    const body = await readBody(response, accept, maxHealthBytes);
    try {
      return { httpStatus, payload: body ? JSON.parse(body) : null };
    } catch {
      return { httpStatus, payload: null };
    }
  } catch {
    return { status: signal.aborted ? "timeout" : "request_failed" };
  }
}

async function checkService(fetcher, origin, service, session) {
  const path = `/api/${service}/v1/health`;
  const anonymous = await probe(fetcher, origin, path, "application/json");
  if (anonymous.status) return anonymous;
  if (
    anonymous.httpStatus !== 401 ||
    anonymous.payload?.detail !== "Sign in required."
  ) {
    return {
      status: "access_gate_unverified",
      httpStatus: anonymous.httpStatus,
    };
  }

  const result = await probe(
    fetcher,
    origin,
    path,
    "application/json",
    session,
  );
  if (result.status) return result;
  const { httpStatus, payload } = result;
  const detail = payload?.detail;
  let status = "unexpected_response";
  if (httpStatus === 200) {
    if (
      service === "geodata" &&
      payload?.status === "ready" &&
      payload.storage === "postgresql-postgis" &&
      Number.isInteger(payload.schema_version) &&
      typeof payload.postgis === "string" &&
      payload.etl_engine === "pyspark" &&
      typeof payload.spark_version === "string"
    )
      status = "ready";
    if (service === "mapdiff") {
      if (payload?.status === "ok") status = "ready";
      if (payload?.status === "unconfigured") status = "model_unconfigured";
    }
  } else if (httpStatus === 401 || httpStatus === 403) {
    status = "access_denied";
    if (detail === "Sign in required.") status = "invalid_session";
    if (
      detail?.code === "authentication_required" ||
      detail === "Invalid bearer token"
    )
      status = "service_credentials_rejected";
  } else if (httpStatus === 503) {
    status = knownServiceErrors.has(detail?.code)
      ? detail.code
      : "service_unavailable";
    if (detail === "This mapping service is not configured.")
      status = "gateway_unconfigured";
    if (
      detail?.code === "service_unconfigured" ||
      detail === "Mapping service authentication is unconfigured"
    )
      status = "service_auth_unconfigured";
  } else if (httpStatus >= 500) {
    status = "service_unavailable";
  }
  return { status, httpStatus };
}

export async function checkLive(env, fetcher = fetch) {
  const origin = managedOrigin(env.SHERPAI_CHECK_ORIGIN);
  const frontend = origin
    ? await probe(fetcher, origin, "/login", "text/html")
    : {
        status: env.SHERPAI_CHECK_ORIGIN ? "invalid_origin" : "origin_missing",
      };
  const session = env.SHERPAI_CHECK_SESSION;
  const skip =
    frontend.status !== "reachable"
      ? "frontend_unverified"
      : !session
        ? "session_missing"
        : !sessionPattern.test(session)
          ? "invalid_session"
          : null;
  const checks = await Promise.all(
    services.map(async (service) => [
      service,
      skip
        ? { status: "not_checked", reason: skip }
        : await checkService(fetcher, origin, service, session),
    ]),
  );
  return { mode: "live", frontend, ...Object.fromEntries(checks) };
}

const usage =
  "Usage: node scripts/check-deployment.mjs [--live|--help]\n" +
  "Default checks the process environment. Live checks require SHERPAI_CHECK_ORIGIN.\n" +
  "Set SHERPAI_CHECK_SESSION to check authenticated mapping health.";

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
  } else if (args.length === 0 || (args.length === 1 && args[0] === "--live")) {
    const report = args.length
      ? await checkLive(process.env)
      : checkConfiguration(process.env);
    console.log(JSON.stringify(report, null, 2));
    const ready =
      report.mode === "configuration"
        ? report.frontend.status === "configured" &&
          report.mapping.status === "configured"
        : report.frontend.status === "reachable" &&
          services.every((service) => report[service].status === "ready");
    process.exitCode = ready ? 0 : 1;
  } else {
    console.error(usage);
    process.exitCode = 2;
  }
}
