import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import test from "node:test";
import { existingMongoSocket } from "./local-mongo.mjs";

test(
  "local launcher only reuses a reachable private socket held by the lock owner",
  { skip: process.platform !== "darwin" },
  async (t) => {
    const folder = await mkdtemp("/tmp/sherpai-test-");
    t.after(() => rm(folder, { recursive: true, force: true }));
    const path = join(folder, "mongo.sock");
    const server = createServer();
    server.listen(path);
    await once(server, "listening");
    t.after(() => new Promise((resolve) => server.close(resolve)));
    await writeFile(join(folder, "mongod.lock"), String(process.pid));
    const socket = await existingMongoSocket(
      folder,
      async ({ path: candidate }) => candidate.endsWith(path),
    );
    assert.ok(socket?.endsWith(path));
    assert.equal(await existingMongoSocket(folder, async () => false), null);
    await writeFile(join(folder, "mongod.lock"), "invalid");
    assert.equal(await existingMongoSocket(folder, async () => true), null);
  },
);
