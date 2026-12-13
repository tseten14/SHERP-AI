// Run after next build, separately from the configured account tests.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { test } from "node:test";

test(
  "unconfigured sign-in and signup keep the return path without requesting credentials",
  {
    timeout: 30000,
  },
  async (t) => {
    const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
    const server = spawn(
      process.execPath,
      [next, "start", "--hostname", "127.0.0.1", "--port", "0"],
      {
        cwd: new URL("../apps/web/", import.meta.url),
        env: { ...process.env, SHERPAI_GATE_SECRET: "", NO_COLOR: "1" },
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    t.after(async () => {
      if (server.exitCode !== null || server.signalCode !== null) return;
      const stopped = once(server, "exit");
      server.kill("SIGTERM");
      await stopped;
    });
    const lines = createInterface({ input: server.stdout });
    let origin;
    for await (const line of lines) {
      origin ??= line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (origin && line.includes("Ready in")) break;
    }
    assert.ok(origin, "Isolated server failed to start");
    for (const path of ["/login", "/signup"]) {
      const url = path + "?next=%2Fwork";
      const response = await fetch(origin + url, {
        redirect: "error",
        signal: t.signal,
      });
      assert.equal(response.status, 200);
      const body = await response.text();
      assert.match(body, /Workspace temporarily unavailable/);
      assert.doesNotMatch(body, /type="password"/);
      assert.ok(body.includes('href="' + url + '"'));
    }
    const health = await fetch(origin + "/api/geodata/v1/health", {
      signal: t.signal,
    });
    assert.equal(health.status, 401);
    assert.match(health.headers.get("cache-control"), /no-store/);
    await health.body.cancel();
  },
);
