import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkConfiguration, checkLive } from "./check-deployment.mjs";

const origin = "https://studio.example.test";
const session = "x".repeat(43);
const frontend = () =>
  new Response('<form action="/api/login" method="post"></form>', {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
const signedOut = () =>
  Response.json({ detail: "Sign in required." }, { status: 401 });
const geoHealthy = {
  status: "ready",
  storage: "postgresql-postgis",
  schema_version: 1,
  postgis: "3.6.0",
  etl_engine: "pyspark",
  spark_version: "4.1.2",
};

test("configuration reports names and status without values", () => {
  const env = {
    SHERPAI_PUBLIC_ORIGIN: origin,
    SHERPAI_GATE_SECRET: "fixture-secret-to-redact",
    SHERPAI_ACCOUNTS_DB: "/private/example-accounts.sqlite",
    SHERPAI_GEODATA_URL: "http://127.0.0.1:8767",
    SHERPAI_MAPDIFF_URL: "http://remote.example.test",
  };
  const report = checkConfiguration(env);
  assert.deepEqual(report.frontend, {
    status: "configured",
    checks: {
      SHERPAI_PUBLIC_ORIGIN: "present",
      SHERPAI_GATE_SECRET: "present",
      SHERPAI_ACCOUNTS_DB: "present",
    },
  });
  assert.deepEqual(report.mapping, {
    status: "configuration_incomplete",
    checks: {
      SHERPAI_GEODATA_URL: "present",
      SHERPAI_MAPDIFF_URL: "invalid",
      SHERPAI_MAPPING_TOKEN: "missing",
    },
  });
  for (const value of Object.values(env))
    assert.equal(JSON.stringify(report).includes(value), false);
});

test("CLI default uses configuration mode and incomplete reports exit 1", () => {
  const cli = fileURLToPath(new URL("./check-deployment.mjs", import.meta.url));
  const env = { SHERPAI_CHECK_ORIGIN: origin, SHERPAI_CHECK_SESSION: session };
  const result = spawnSync(process.execPath, [cli], { env, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).mode, "configuration");
  assert.equal(result.stdout.includes(session), false);
  const badArg = spawnSync(process.execPath, [cli, session], {
    env,
    encoding: "utf8",
  });
  assert.equal(badArg.status, 2);
  assert.equal(badArg.stderr.includes(session), false);
});

test("live mode requires an explicit HTTPS origin and a well-formed session", async () => {
  for (const invalid of [
    undefined,
    "http://studio.example.test",
    origin + "/path",
    "https://user:pass@studio.example.test",
  ]) {
    const result = await checkLive(
      { SHERPAI_CHECK_ORIGIN: invalid, SHERPAI_CHECK_SESSION: session },
      () => assert.fail("an invalid origin must not reach fetch"),
    );
    assert.equal(
      result.frontend.status,
      invalid ? "invalid_origin" : "origin_missing",
    );
    assert.equal(result.geodata.status, "not_checked");
  }

  for (const [cookie, reason] of [
    [undefined, "session_missing"],
    ["bad cookie", "invalid_session"],
  ]) {
    const result = await checkLive(
      { SHERPAI_CHECK_ORIGIN: origin, SHERPAI_CHECK_SESSION: cookie },
      (url, request) => {
        assert.equal(url.href, origin + "/login");
        assert.equal(request.headers.cookie, undefined);
        return frontend();
      },
    );
    assert.equal(result.frontend.status, "reachable");
    assert.deepEqual(result.geodata, { status: "not_checked", reason });
  }
});

test("live mode sends the session only to authenticated same-origin health checks", async () => {
  const seen = new Map();
  const result = await checkLive(
    {
      SHERPAI_CHECK_ORIGIN: origin,
      SHERPAI_CHECK_SESSION: session,
      SHERPAI_MAPPING_TOKEN: "fixture-shared-token",
    },
    (url, request) => {
      assert.equal(url.origin, origin);
      assert.equal(request.method, "GET");
      assert.equal(request.redirect, "manual");
      assert.equal(request.headers.authorization, undefined);
      assert.ok(request.signal instanceof AbortSignal);
      const previous = seen.get(url.pathname) ?? 0;
      seen.set(url.pathname, previous + 1);
      if (!previous) {
        assert.equal(request.headers.cookie, undefined);
        return url.pathname === "/login" ? frontend() : signedOut();
      }
      assert.equal(request.headers.cookie, "sherpai_gate=" + session);
      return Response.json(
        url.pathname.includes("geodata") ? geoHealthy : { status: "ok" },
      );
    },
  );
  assert.deepEqual(result, {
    mode: "live",
    frontend: { status: "reachable", httpStatus: 200 },
    geodata: { status: "ready", httpStatus: 200 },
    mapdiff: { status: "ready", httpStatus: 200 },
  });
  assert.deepEqual(Object.fromEntries(seen), {
    "/login": 1,
    "/api/geodata/v1/health": 2,
    "/api/mapdiff/v1/health": 2,
  });
});

test("unexpected anonymous gates prevent the session from being sent", async () => {
  const result = await checkLive(
    { SHERPAI_CHECK_ORIGIN: origin, SHERPAI_CHECK_SESSION: session },
    (url, request) => {
      assert.equal(request.headers.cookie, undefined);
      if (url.pathname === "/login") return frontend();
      if (url.pathname.includes("geodata")) return Response.json(geoHealthy);
      return Response.redirect("https://other.example.test/private", 302);
    },
  );
  assert.equal(result.geodata.status, "access_gate_unverified");
  assert.equal(result.mapdiff.status, "unexpected_redirect");
  assert.equal(JSON.stringify(result).includes("other.example.test"), false);
});

test("live mode separates frontend success, missing gateway configuration and model readiness", async () => {
  const result = await checkLive(
    { SHERPAI_CHECK_ORIGIN: origin, SHERPAI_CHECK_SESSION: session },
    (url, request) => {
      if (url.pathname === "/login") return frontend();
      if (!request.headers.cookie) return signedOut();
      return url.pathname.includes("geodata")
        ? Response.json(
            { detail: "This mapping service is not configured." },
            { status: 503 },
          )
        : Response.json({
            status: "unconfigured",
            ignored: "fixture-private-value",
          });
    },
  );
  assert.equal(result.frontend.status, "reachable");
  assert.equal(result.geodata.status, "gateway_unconfigured");
  assert.equal(result.mapdiff.status, "model_unconfigured");
  assert.equal(JSON.stringify(result).includes("fixture-private-value"), false);
});

test("private health reports known backend errors and discards oversized bodies", async () => {
  const result = await checkLive(
    { SHERPAI_CHECK_ORIGIN: origin, SHERPAI_CHECK_SESSION: session },
    (url, request) => {
      if (url.pathname === "/login") return frontend();
      if (!request.headers.cookie) return signedOut();
      return url.pathname.includes("geodata")
        ? Response.json(
            { detail: { code: "spark_unavailable", message: "private path" } },
            { status: 503 },
          )
        : Response.json({ status: "ok", ignored: "x".repeat(16_384) });
    },
  );
  assert.equal(result.geodata.status, "spark_unavailable");
  assert.equal(result.mapdiff.status, "unexpected_response");
  assert.equal(JSON.stringify(result).includes("private path"), false);
});

test("live mode distinguishes an expired session from rejected service credentials", async () => {
  const result = await checkLive(
    { SHERPAI_CHECK_ORIGIN: origin, SHERPAI_CHECK_SESSION: session },
    (url, request) => {
      if (url.pathname === "/login") return frontend();
      if (!request.headers.cookie || url.pathname.includes("geodata"))
        return signedOut();
      return Response.json({ detail: "Invalid bearer token" }, { status: 401 });
    },
  );
  assert.equal(result.geodata.status, "invalid_session");
  assert.equal(result.mapdiff.status, "service_credentials_rejected");
});

test("unreachable frontend prevents authenticated probes and hides transport errors", async () => {
  const result = await checkLive(
    { SHERPAI_CHECK_ORIGIN: origin, SHERPAI_CHECK_SESSION: session },
    (url, request) => {
      assert.equal(url.pathname, "/login");
      assert.equal(request.headers.cookie, undefined);
      throw new Error("fixture transport details");
    },
  );
  assert.equal(result.frontend.status, "request_failed");
  assert.deepEqual(result.mapdiff, {
    status: "not_checked",
    reason: "frontend_unverified",
  });
  assert.equal(
    JSON.stringify(result).includes("fixture transport details"),
    false,
  );
});

test("a maintenance page or unrelated HTML cannot pass as a sign-in form", async () => {
  for (const [html, status] of [
    ["<h1>Workspace temporarily unavailable</h1>", "accounts_unavailable"],
    ["<html></html>", "unexpected_response"],
  ]) {
    const result = await checkLive(
      { SHERPAI_CHECK_ORIGIN: origin, SHERPAI_CHECK_SESSION: session },
      (url, request) => {
        assert.equal(url.pathname, "/login");
        assert.equal(request.headers.cookie, undefined);
        return new Response(html, { headers: { "content-type": "text/html" } });
      },
    );
    assert.equal(result.frontend.status, status);
    assert.equal(result.geodata.status, "not_checked");
  }
});
