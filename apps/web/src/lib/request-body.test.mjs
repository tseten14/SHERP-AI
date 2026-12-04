import assert from "node:assert/strict";
import test from "node:test";
import { readAccountForm, readBoundedBody } from "./request-body.ts";

test("bounded byte reads accept an exact limit and stop before retaining extra chunks", async () => {
  const absolute = "http://127.0.0.1";
  const body = new TextEncoder().encode("sample");
  assert.deepEqual(
    await readBoundedBody(new Request(absolute, { method: "POST", body }), 6),
    body,
  );
  assert.equal(
    await readBoundedBody(new Request(absolute, { method: "POST", body }), 5),
    null,
  );
});

test("account parser preserves browser form formats", async () => {
  const multipart = new FormData();
  multipart.set("username", "demo_user");
  const urlencoded = new URLSearchParams(multipart);
  for (const body of [multipart, urlencoded]) {
    const { form } = await readAccountForm(
      new Request("http://127.0.0.1", { method: "POST", body }),
    );
    assert.equal(form.get("username"), "demo_user");
  }
  const unsupported = await readAccountForm(
    new Request("http://127.0.0.1", { method: "POST", body: "demo" }),
  );
  assert.equal(unsupported.status, 415);
});
