import assert from "node:assert/strict";
import test from "node:test";
import { companionTarget, localMountAllowed } from "./companion-mount.mjs";

const app = { local: "http://127.0.0.1:8181/" };
const local = { SHERPAI_DEV_ORIGIN: "http://127.0.0.1:3000" };

test("only local development mounts can receive readiness probes with a host session", () => {
  assert.equal(companionTarget(app, local).href, app.local);
  assert.equal(localMountAllowed(undefined, local), true);
  assert.equal(localMountAllowed("http://localhost:8181", local), true);
  assert.equal(localMountAllowed("https://tool.example.org", local), false);
  assert.equal(
    localMountAllowed(undefined, {
      SHERPAI_DEV_ORIGIN: "http://tool.example.org",
    }),
    false,
  );
});

test("managed deployments require HTTPS tool origins and reject loopback fallbacks", () => {
  const published = "https://tool.example.org/map";
  for (const config of [
    { VERCEL: "1" },
    { SHERPAI_PUBLIC_ORIGIN: "https://studio.example.org" },
  ]) {
    const env = { ...local, ...config };
    assert.equal(localMountAllowed(undefined, env), false);
    assert.equal(companionTarget(app, env), null);
    assert.equal(companionTarget({ ...app, published }, env).href, published);
    for (const url of [
      "http://tool.example.org",
      "https://localhost",
      "https://[::1]",
      "https://user@tool.example.org",
    ]) {
      assert.equal(companionTarget({ ...app, url }, env), null);
    }
  }
});
