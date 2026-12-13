import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

process.env.SHERPAI_ACCOUNTS_DB = join(
  mkdtempSync(join(tmpdir(), "sherpai-accounts-")),
  "accounts.sqlite",
);
process.env.SHERPAI_GATE_USER = "seed_user";
process.env.SHERPAI_GATE_PASSWORD = "seed-password";

test("accounts are stored locally and the initial studio user can sign in", async () => {
  const { createAccount, verifyAccount } = await import("./accounts.mjs");

  assert.equal(await verifyAccount("seed_user", "seed-password"), "seed_user");
  assert.equal(await verifyAccount("seed_user", "wrong-password"), null);

  const created = await createAccount(
    "new_user",
    "local-pass-1",
    "local-pass-1",
  );
  assert.equal(created.ok, true);
  assert.equal(await verifyAccount("New_User", "local-pass-1"), "new_user");
  assert.equal(
    (await createAccount("new_user", "local-pass-1", "local-pass-1")).error,
    "taken",
  );
  assert.equal(
    (await createAccount("ab", "local-pass-1", "local-pass-1")).error,
    "invalid",
  );
  assert.equal(
    (await createAccount("third_user", "short", "short")).error,
    "short",
  );
  assert.equal(
    (await createAccount("third_user", "local-pass-1", "other-pass-1")).error,
    "mismatch",
  );
  const { DatabaseSync } = await import("node:sqlite");
  const database = new DatabaseSync(process.env.SHERPAI_ACCOUNTS_DB);
  database
    .prepare("UPDATE accounts SET password_hash = ? WHERE username = ?")
    .run("scrypt$not-valid$", "new_user");
  database.close();
  assert.equal(await verifyAccount("new_user", "local-pass-1"), null);
});

test("reserved operator identities require an existing account and retain normal username handling", async () => {
  const { createAccount, isMappingOperator, verifyAccount } =
    await import("./accounts.mjs");
  process.env.SHERPAI_MAPPING_OPERATORS = "Reserved_Audit";
  assert.equal(isMappingOperator("reserved_audit"), true);
  assert.deepEqual(
    await createAccount("reserved_audit", "local-pass-1", "local-pass-1"),
    {
      ok: false,
      error: "taken",
    },
  );
  assert.equal(await verifyAccount("reserved_audit", "local-pass-1"), null);
  delete process.env.SHERPAI_MAPPING_OPERATORS;
});

test("login budgets are shared by normalized username and expire or reset", async () => {
  const { admitAccountRequest, clearAccountLoginAttempts } =
    await import("./accounts.mjs");
  const now = 100_000;
  for (let attempt = 0; attempt < 10; attempt++)
    assert.equal(await admitAccountRequest("login", "cap_user", now), true);
  assert.equal(await admitAccountRequest("login", "Cap_User", now), false);
  assert.equal(await admitAccountRequest("login", "another_user", now), true);
  await clearAccountLoginAttempts("CAP_USER");
  assert.equal(await admitAccountRequest("login", "cap_user", now), true);
  assert.equal(
    await admitAccountRequest("login", "cap_user", now + 900_000),
    true,
  );
});

test("API admission budgets isolate accounts and actions and reset after expiry", async () => {
  const { admitApiRequest } = await import("./accounts.mjs");
  const now = 1_100_000;
  const claim = (name, at = now) => admitApiRequest("mapdiff", name, at);

  for (let attempt = 0; attempt < 12; attempt++)
    assert.equal(await claim("map_worker_0"), true);
  assert.equal(await claim("MAP_WORKER_0"), false);
  assert.equal(await admitApiRequest("geodata", "map_worker_0", now), true);

  for (let account = 1; account < 5; account++) {
    for (let attempt = 0; attempt < 12; attempt++)
      assert.equal(await claim(`map_worker_${account}`), true);
  }
  assert.equal(await claim("map_worker_5"), false);
  assert.equal(await claim("map_worker_5", now + 60_000), true);
  assert.equal(await claim("map_worker_0", now + 60_000), true);
});

test("closed registration preserves sign-in for an existing account", async () => {
  const { createAccount, registrationOpen, verifyAccount } =
    await import("./accounts.mjs");
  const oldMode = process.env.SHERPAI_SIGNUP_MODE;
  process.env.SHERPAI_SIGNUP_MODE = "closed";
  try {
    assert.equal(registrationOpen(), false);
    assert.equal(
      (await createAccount("closed_audit", "local-pass-1", "local-pass-1"))
        .error,
      "closed",
    );
    assert.equal(
      await verifyAccount("seed_user", "seed-password"),
      "seed_user",
    );
  } finally {
    if (oldMode === undefined) delete process.env.SHERPAI_SIGNUP_MODE;
    else process.env.SHERPAI_SIGNUP_MODE = oldMode;
  }
});
