import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createGateSession } from "./accounts.mjs";
import {
  browserPostAllowed,
  gateCookieAttributes,
  gateTokenValid,
  issueGateToken,
  parseGateSession,
  readCookie,
  requestOrigin,
  revokeGateToken,
  safeNextPath,
} from "./site-gate.mjs";

process.env.SHERPAI_ACCOUNTS_DB = join(
  mkdtempSync(join(tmpdir(), "sherpai-session-")),
  "accounts.sqlite",
);
process.env.SHERPAI_GATE_USER = "gate_user";
process.env.SHERPAI_GATE_PASSWORD = "gate-test-password";
process.env.SHERPAI_GATE_SECRET = "gate-test-secret";

test("stored sessions use opaque cookies and support independent expiration and revocation", async () => {
  const issued = Date.now();
  const token = await issueGateToken("gate_user");
  const latest = Date.now();
  const second = await issueGateToken("gate_user");
  assert.notEqual(token, second);
  const session = await parseGateSession(token);
  assert.equal(session?.username, "gate_user");
  const lifetime = gateCookieAttributes(true).maxAge * 1000;
  assert.ok(session.expiresAt >= issued + lifetime);
  assert.ok(session.expiresAt <= latest + lifetime);
  assert.equal(await gateTokenValid(`${token}x`), false);
  assert.equal(await gateTokenValid(""), false);
  assert.equal(
    await gateTokenValid(await createGateSession("gate_user", Date.now() - 1)),
    false,
  );

  const database = new DatabaseSync(process.env.SHERPAI_ACCOUNTS_DB);
  assert.ok(
    database
      .prepare("SELECT fingerprint FROM gate_sessions")
      .all()
      .every(
        ({ fingerprint }) => fingerprint !== token && fingerprint !== second,
      ),
  );
  database.close();
  if (process.platform !== "win32")
    assert.equal(statSync(process.env.SHERPAI_ACCOUNTS_DB).mode & 0o077, 0);

  await revokeGateToken(token);
  assert.equal(await gateTokenValid(token), false);
  assert.equal(await gateTokenValid(second), true);
  process.env.SHERPAI_GATE_SECRET = "gate-test-secret-rotated";
  assert.equal(await gateTokenValid(second), false);
});

test("gate cookies are host-only and use Secure on HTTPS", () => {
  const attributes = {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  };
  assert.deepEqual(gateCookieAttributes(true), { ...attributes, secure: true });
  assert.deepEqual(gateCookieAttributes(false), {
    ...attributes,
    secure: false,
  });
});

test("the configured public origin controls account redirects and browser writes", (t) => {
  const previous = process.env.SHERPAI_PUBLIC_ORIGIN;
  const origin = "https://studio.example.test";
  process.env.SHERPAI_PUBLIC_ORIGIN = origin + "/";
  t.after(() => {
    if (previous === undefined) delete process.env.SHERPAI_PUBLIC_ORIGIN;
    else process.env.SHERPAI_PUBLIC_ORIGIN = previous;
  });

  const post = (source, site = "same-origin") =>
    new Request("http://localhost:3000/api/login", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        "x-forwarded-proto": "http",
        origin: source,
        "sec-fetch-site": site,
      },
    });
  assert.equal(requestOrigin(post(origin)), origin);
  assert.equal(browserPostAllowed(post(origin)), true);
  assert.equal(browserPostAllowed(post("http://localhost:3000")), false);
  assert.equal(browserPostAllowed(post(origin, "cross-site")), false);
  const previousVercel = process.env.VERCEL;
  process.env.VERCEL = "1";
  try {
    assert.equal(browserPostAllowed(post("http://localhost:3000")), true);
  } finally {
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
  }
});

test("cookie reading and same-site navigation handle ordinary invalid input", () => {
  assert.equal(
    readCookie("theme=light; sherpai_gate=abc%2Edef", "sherpai_gate"),
    "abc.def",
  );
  assert.equal(readCookie("sherpai_gate=%", "sherpai_gate"), "");
  assert.equal(safeNextPath("/work?tab=1"), "/work?tab=1");
  assert.equal(safeNextPath("/work/../map?mode=car"), "/map?mode=car");
  assert.equal(safeNextPath("/work/..//"), "/");
  assert.equal(safeNextPath("https://example.test"), "/");
  assert.equal(safeNextPath("//example.test"), "/");
  assert.equal(safeNextPath("/login"), "/");
  assert.equal(safeNextPath("/signup?next=/signup"), "/");
  assert.equal(safeNextPath("/\\\\evil.com"), "/");
});
