import assert from "node:assert/strict";
import { createServer, get } from "node:http";
import { once } from "node:events";
import test from "node:test";
import {
  authorizeUpgrade,
  companionEnvironment,
  mountedCookies,
  stripHostCookie,
} from "./companion-boundary.mjs";
import { GATE_COOKIE } from "../apps/web/src/lib/site-gate.mjs";

test("only a verified upgrade reaches hot reload, without the host session", async () => {
  for (const allowed of [false, true]) {
    const cookie = GATE_COOKIE + "=session; theme=dark";
    const req = {
      headers: { cookie },
      rawHeaders: ["Cookie", cookie],
      headersDistinct: { cookie: [cookie] },
    };
    const events = [];
    const socket = {
      pause: () => events.push("pause"),
      resume: () => events.push("resume"),
      destroy: () => events.push("destroy"),
    };
    const verification = Promise.withResolvers();
    const pending = authorizeUpgrade(
      req,
      socket,
      (request) => {
        events.push(request.headers.cookie);
        return verification.promise;
      },
      () => events.push(req.headers.cookie),
    );
    assert.deepEqual(events, ["pause", cookie]);
    assert.equal(req.headers.cookie, "theme=dark");
    verification.resolve(allowed);
    await pending;
    assert.deepEqual(
      events,
      allowed
        ? ["pause", cookie, "theme=dark", "resume"]
        : ["pause", cookie, "destroy"],
    );
  }
});

test("tools receive their session but no copy of the host cookie", async (t) => {
  const server = createServer((req, res) => {
    const before = req.headersDistinct;
    stripHostCookie(req);
    res.end(
      JSON.stringify({
        cookies: req.headers.cookie,
        distinct: before.cookie,
        raw: req.rawHeaders,
        accept: req.headersDistinct.accept,
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  for (const other of [
    "",
    "theme=dark; contacts=s%3Aabc==; sherpai_gate_extra=ok",
  ]) {
    const cookie = [GATE_COOKIE + "=first", other, GATE_COOKIE + "=second"]
      .filter(Boolean)
      .join("; ");
    const request = get({
      hostname: "127.0.0.1",
      port: server.address().port,
      headers: { cookie, accept: "application/json" },
    });
    const [response] = await once(request, "response");
    let text = "";
    for await (const chunk of response) text += chunk;
    const data = JSON.parse(text);
    assert.equal(data.cookies, other || undefined);
    assert.deepEqual(data.distinct, other ? [other] : undefined);
    assert.deepEqual(data.accept, ["application/json"]);
    assert.doesNotMatch(data.raw.join(" "), /first|second/);
  }
});

test("mounted API responses cannot replace the host cookie", () => {
  assert.deepEqual(
    mountedCookies(
      [
        GATE_COOKIE + "=value; Path=/; HttpOnly",
        "contacts=one; Path=/; SameSite=Lax",
        "contacts=two; Path=/session; HttpOnly",
        "theme=dark; Max-Age=3600",
      ],
      "/local-tools/traffic/",
    ),
    [
      "contacts=one; Path=/local-tools/traffic/api; SameSite=Lax",
      "contacts=two; Path=/local-tools/traffic/session; HttpOnly",
      "theme=dark; Max-Age=3600",
    ],
  );
});

test("companion child processes do not inherit host credentials", () => {
  const source = {
    PATH: "/usr/bin",
    OPENAI_API_KEY: "test",
    SHERPAI_GATE_SECRET: "test",
    SHERPAI_GATE_PASSWORD: "test",
    SHERPAI_ACCOUNTS_DB: "test",
    SHERPAI_MAPPING_TOKEN: "test",
    MAP_DATABASE_URL: "test",
    MAP_DETECT_TOKEN: "test",
    SHERPAI_REAL_ESTATE_IMPORT: "test",
  };
  assert.deepEqual(companionEnvironment(source), { PATH: source.PATH });
  assert.equal(source.SHERPAI_GATE_SECRET, "test");
});
