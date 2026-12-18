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
process.env.SHERPAI_GATE_SECRET = "test-only-session-secret";
process.env.SHERPAI_SIGNUP_MODE = "open";
process.env.SHERPAI_MAPPING_OPERATORS = "";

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

test("only a valid password change rotates the configured account and revokes its sessions", async (t) => {
  const originalFile = process.env.SHERPAI_ACCOUNTS_DB;
  const originalPassword = process.env.SHERPAI_GATE_PASSWORD;
  process.env.SHERPAI_ACCOUNTS_DB = originalFile + ".rotation";
  t.after(() => {
    process.env.SHERPAI_ACCOUNTS_DB = originalFile;
    process.env.SHERPAI_GATE_PASSWORD = originalPassword;
  });

  // A fresh module repeats startup against the same disposable database.
  let launch = 0;
  function restart(password) {
    process.env.SHERPAI_GATE_PASSWORD = password;
    return import(`./accounts.mjs?rotation=${++launch}`);
  }

  const expires = Date.now() + 60_000;
  const tooLong = "x".repeat(201);
  const initial = await restart(tooLong);
  await assert.rejects(
    initial.createGateSession("seed_user", expires),
    /account no longer exists/,
  );

  const first = "testpass";
  const seeded = await restart(first);
  assert.equal(await seeded.verifyAccount("seed_user", first), "seed_user");
  const token = await seeded.createGateSession("seed_user", expires);
  const otherDevice = await seeded.createGateSession("seed_user", expires);
  await seeded.createAccount("reader", "reader-pass", "reader-pass");
  const reader = await seeded.createGateSession("reader", expires);

  for (const password of [first, "short", tooLong]) {
    const kept = await restart(password);
    assert.equal(await kept.verifyAccount("seed_user", first), "seed_user");
    assert.equal((await kept.readGateSession(token))?.username, "seed_user");
  }

  const last = "y".repeat(200);
  const rotated = await restart(last);
  assert.equal(await rotated.verifyAccount("seed_user", last), "seed_user");
  assert.equal(await rotated.verifyAccount("seed_user", first), null);
  assert.equal(await rotated.readGateSession(token), null);
  assert.equal(await rotated.readGateSession(otherDevice), null);
  assert.equal((await rotated.readGateSession(reader))?.username, "reader");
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

test("chat allows eight questions per minute and forty across accounts", async () => {
  const { admitApiRequest } = await import("./accounts.mjs");
  const now = 2_000_000;
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 8; j++)
      assert.equal(await admitApiRequest("chat", "chat_" + i, now), true);
    assert.equal(await admitApiRequest("chat", "chat_" + i, now), false);
  }
  assert.equal(await admitApiRequest("chat", "another_user", now), false);
  assert.equal(await admitApiRequest("chat", "chat_0", now + 60_000), true);
});

test("gmail sign-in stores the address and can reopen an existing username", async () => {
  const { createAccount, loginWithGoogle, verifyAccount } = await import(
    "./accounts.mjs"
  );
  assert.deepEqual(
    await createAccount("ada_user", "local-pass-1", "local-pass-1"),
    { ok: true, username: "ada_user" },
  );
  assert.equal(
    await loginWithGoogle({
      sub: "google-sub-ada",
      email: "Ada_User@gmail.com",
      emailVerified: true,
      name: "Ada User",
    }),
    "ada_user",
  );
  assert.equal(
    await verifyAccount("ada_user@gmail.com", "local-pass-1"),
    "ada_user",
  );
  assert.equal(await verifyAccount("ada_user", "local-pass-1"), "ada_user");
  const created = await loginWithGoogle({
    sub: "google-sub-new",
    email: "new.person@gmail.com",
    emailVerified: true,
    name: "New Person",
  });
  assert.equal(created, "newperson");
  assert.equal(
    await loginWithGoogle({
      sub: "google-sub-new",
      email: "new.person@gmail.com",
      emailVerified: true,
      name: "New Person",
    }),
    "newperson",
  );
  assert.equal(await verifyAccount("new.person@gmail.com", "not-a-password"), null);
});
