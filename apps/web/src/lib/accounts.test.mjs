import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

process.env.SHERPAI_ACCOUNTS_DB = join(mkdtempSync(join(tmpdir(), "sherpai-accounts-")), "accounts.sqlite");
process.env.SHERPAI_GATE_USER = "seed_user";
process.env.SHERPAI_GATE_PASSWORD = "seed-password";

test("accounts are stored locally and the initial studio user can sign in", async () => {
  const { createAccount, verifyAccount } = await import("./accounts.mjs");

  assert.equal(await verifyAccount("seed_user", "seed-password"), "seed_user");
  assert.equal(await verifyAccount("seed_user", "wrong-password"), null);

  const created = await createAccount("new_user", "local-pass-1", "local-pass-1");
  assert.equal(created.ok, true);
  assert.equal(await verifyAccount("New_User", "local-pass-1"), "new_user");
  assert.equal((await createAccount("new_user", "local-pass-1", "local-pass-1")).error, "taken");
  assert.equal((await createAccount("ab", "local-pass-1", "local-pass-1")).error, "invalid");
  assert.equal((await createAccount("third_user", "short", "short")).error, "short");
  assert.equal((await createAccount("third_user", "local-pass-1", "other-pass-1")).error, "mismatch");
  const { DatabaseSync } = await import("node:sqlite");
  const database = new DatabaseSync(process.env.SHERPAI_ACCOUNTS_DB);
  database.prepare("UPDATE accounts SET password_hash = ? WHERE username = ?").run("scrypt$not-valid$", "new_user");
  database.close();
  assert.equal(await verifyAccount("new_user", "local-pass-1"), null);
});
