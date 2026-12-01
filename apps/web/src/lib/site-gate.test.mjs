import assert from "node:assert/strict";
import test from "node:test";
import {
  gateTokenValid,
  issueGateToken,
  readCookie,
  safeNextPath,
} from "./site-gate.mjs";

test("a signed cookie is bound to the account username", async () => {
  process.env.SHERPAI_GATE_SECRET = "gate-test-secret";

  const token = await issueGateToken("gate_user");
  assert.equal(await gateTokenValid(token), true);
  assert.equal(await gateTokenValid(`${token}x`), false);
  assert.equal(await gateTokenValid(""), false);
  assert.equal(
    readCookie("theme=light; sherpai_gate=abc%2Edef", "sherpai_gate"),
    "abc.def",
  );
  assert.equal(safeNextPath("/work?tab=1"), "/work?tab=1");
  assert.equal(safeNextPath("https://example.test"), "/");
  assert.equal(safeNextPath("//example.test"), "/");
  assert.equal(safeNextPath("/login"), "/");
  assert.equal(safeNextPath("/signup?next=/signup"), "/");
  assert.equal(safeNextPath("/\\\\evil.com"), "/");
});
