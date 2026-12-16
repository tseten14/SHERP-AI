import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import fs, { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const execute = promisify(execFile);
const digest = (text) => createHash("sha256").update(text).digest("hex");
const packContents = "fixture city";
const cityPack = "city-" + digest(packContents) + ".pck";
const world = {
  version: 1,
  crs: "EPSG:32617",
  chunks: { "0_0": {} },
  cityPack,
};

async function installation(root) {
  const city = join(root, "ann-arbor");
  const game = join(city, "roam-fixture");
  await mkdir(join(city, "native"), { recursive: true });
  await mkdir(game);
  const writeCity = (name, value) =>
    writeFile(join(city, name), JSON.stringify(value));
  const pack = join(city, "native", cityPack);
  await writeCity("world.json", world);
  await writeCity("views.json", []);
  await writeFile(pack, packContents);
  const files = [
    "0_0.res",
    "roads.json",
    "walker.scn",
    "hiker.scn",
    "pedestrian.scn",
    ...["sedan-detail", "suv", "pickup"].flatMap((name) => [
      name + ".scn",
      name + "-far.scn",
    ]),
    ...["motor", "horn", "wind", "rain", "shift", "impact", "tire"].map(
      (name) => name + ".wav",
    ),
  ];
  const catalog = {
    version: 1,
    cityPack,
    directory: "roam-fixture",
    navigation: ["0_0"],
    sha256: Object.fromEntries(files.map((name) => [name, digest(name)])),
  };
  await Promise.all(files.map((name) => writeFile(join(game, name), name)));
  await writeCity("free-roam.json", catalog);
  const engine = join(root, "test-engine");
  // This executable only writes to the per-test directory and speaks the
  // same line protocol as Godot. No game engine or real game data is used.
  await writeFile(
    engine,
    `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const file = name => path.join(process.env.SHERPAI_GAME_DATA, name);
const scenario = fs.readFileSync(file("scenario"), "utf8");
fs.writeFileSync(file("arguments"), JSON.stringify(process.argv.slice(2)));
const event = data => console.log("SHERPAI_GAME " + JSON.stringify(data));
if (scenario === "crash") process.exit(2);
if (scenario === "embedded") {
  const secret = process.env.SHERPAI_GAME_SECRET;
  const net = require("node:net");
  const connect = () => net.connect(Number(process.env.SHERPAI_GAME_PORT), "127.0.0.1");
  const impostor = connect();
  impostor.end("x".repeat(64));
  impostor.once("close", () => {
    const client = connect();
    client.write(secret.slice(0, 2));
    client.write(secret.slice(2));
    const lines = require("node:readline").createInterface({ input: client });
    lines.on("line", line => {
      const [[kind]] = JSON.parse(line);
      if (kind === "exit") process.exit(0);
      if (kind === "blur") fs.writeFileSync(file("blur"), "yes");
      if (kind === "key") {
        fs.writeFileSync(file("input"), line);
        client.write(Buffer.from([0,0]));
        client.write(Buffer.from([0, 5, 255,216,7,255,217]));
      }
    });
    event({stage:"playable", graphics:"cinematic", theme:process.env.SHERPAI_GAME_THEME, secret});
  });
}
if (scenario === "play") {
  event({stage:"playable", elapsedMs:83, vehicle:"pickup", graphics:"ultra", unwanted:"ignored"});
} else if (scenario !== "embedded") {
  event({stage:"world", elapsedMs:-1, vehicle:"invalid", graphics:"invalid"});
}
console.log("SHERPAI_GAME malformed");
event({stage:"playable", junk:"a".repeat(1100)});
event({stage:"unknown"});
if (scenario !== "exit") setTimeout(() => process.exit(3), 30000);
`,
    { mode: 0o700 },
  );
  return { engine, game, pack, catalog, writeCity };
}

async function waitUntil(check) {
  const end = Date.now() + 5000;
  while (!check()) {
    assert.ok(Date.now() < end, "Timed out waiting for the session state");
    await delay(10);
  }
}

test("native launcher protects its request, asset and process boundaries", async (t) => {
  const root = await mkdtemp(join(os.tmpdir(), "sherpai-launcher-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { engine, game, pack, catalog, writeCity } = await installation(root);
  // Redirect Godot preference reads too, even on a developer's prepared Mac.
  const home = t.mock.method(os, "homedir", () => root);
  syncBuiltinESMExports();
  const environment = {
    SHERPAI_GAME_DATA: root,
    SHERPAI_GODOT: engine,
    SHERPAI_DISABLE_GAME: "",
    VERCEL: "",
  };
  const prior = {};
  for (const [name, value] of Object.entries(environment)) {
    prior[name] = process.env[name];
    process.env[name] = value;
  }
  t.after(() => {
    home.mock.restore();
    syncBuiltinESMExports();
    for (const [name, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const { gamingRequest, roamRoute, cityRoute } =
    await import("../scripts/launcher.mjs");
  const { gameState, stopGame } = await import("../scripts/session.mjs");
  const state = () => gameState(root);
  const lock = join(root, ".playing");
  const scenario = (name) => writeFile(join(root, "scenario"), name);
  const stopped = () => waitUntil(() => !state().running && !existsSync(lock));
  t.afterEach(async () => {
    stopGame();
    await stopped();
  });
  async function request(headers = {}, url = roamRoute, method = "POST") {
    const result = {};
    await gamingRequest(
      {
        method,
        url,
        headers: {
          host: "127.0.0.1:3267",
          origin: "http://127.0.0.1:3267",
          accept: "application/json",
          ...headers,
        },
      },
      {
        writeHead(status, fields) {
          result.status = status;
          result.headers = fields;
        },
        end(data) {
          if (data) result.body = JSON.parse(data);
        },
      },
    );
    return result;
  }

  await t.test(
    "accepts only empty, same-origin requests with listed options",
    async () => {
      for (const headers of [
        { origin: undefined },
        { origin: "https://example.invalid" },
        { "sec-fetch-site": "cross-site" },
      ])
        assert.equal((await request(headers)).status, 403);
      for (const headers of [
        { "transfer-encoding": "chunked" },
        { "content-length": "1" },
        { "content-length": "NaN" },
      ])
        assert.equal((await request(headers)).status, 413);
      for (const headers of [
        { "x-game-action": "exit" },
        { "x-game-action": "play", "x-game-theme": "secret" },
        { "x-game-action": "play", "x-game-token": "x" },
        { "x-game-action": "frames", "x-game-vehicle": "suv" },
        { "x-game-theme": "dark" },
        { "x-game-input": "[]" },
        { "x-game-vehicle": "--script" },
        { "x-game-graphics": "high,low" },
        { "x-game-action": "cancel", "x-game-vehicle": "suv" },
      ])
        assert.equal((await request(headers)).status, 400);
      assert.equal(
        (await request({ "x-game-vehicle": "sedan" }, cityRoute)).status,
        400,
      );
      assert.equal(
        (await request({ "x-game-action": "play" }, cityRoute)).status,
        400,
      );
      assert.equal((await request({}, roamRoute + "/missing")).status, 404);
      assert.equal((await request({}, roamRoute, "PUT")).status, 405);
      assert.equal((await request({ "x-game-action": "cancel" })).status, 409);
      assert.equal(state().running, null);
      assert.equal(existsSync(join(root, "arguments")), false);
    },
  );

  await t.test(
    "reads only validated settings from the local game profile",
    async () => {
      const profile = join(
        root,
        "Library/Application Support/Godot/app_userdata/SherpAI Gaming Simulation",
      );
      await mkdir(profile, { recursive: true });
      const file = join(profile, "free-roam.cfg");
      await writeFile(file, "[game]\nvehicle=1\ngraphics=2\n");
      const saved = await request({}, roamRoute, "GET");
      assert.equal(saved.body.vehicle, "suv");
      assert.equal(saved.body.graphics, "high");
      await writeFile(
        file,
        '[game]\nvehicle="1"\ngraphics=99\n[other]\nvehicle=2\ngraphics=3\n',
      );
      const fallback = await request({}, roamRoute, "GET");
      assert.equal(fallback.body.vehicle, "sedan");
      assert.equal(fallback.body.graphics, "auto");
      await writeFile(
        join(profile, "liberty.cfg"),
        "[game]\nvehicle=2\ngraphics=4\n",
      );
      const liberty = gameState(join(root, "profiles/liberty"));
      assert.equal(liberty.vehicle, "pickup");
      assert.equal(liberty.graphics, "cinematic");
    },
  );

  await t.test(
    "Free Roam status skips repeat scans and sees changes and repairs on the next poll",
    async (t) => {
      const city = join(root, "ann-arbor");
      const available = async () =>
        (await request({}, roamRoute, "GET")).body.available;
      assert.equal(await available(), true);
      const read = t.mock.method(fs, "readFileSync");
      const exists = t.mock.method(fs, "existsSync");
      const inspect = t.mock.method(fs, "lstatSync");
      syncBuiltinESMExports();
      try {
        assert.equal(await available(), true);
        assert.equal(
          read.mock.calls.some(
            ({ arguments: [file] }) =>
              file === join(city, "world.json") ||
              file === join(city, "free-roam.json"),
          ),
          false,
        );
        for (const method of [exists, inspect])
          assert.equal(
            method.mock.calls.some(
              ({ arguments: [file] }) => file === join(game, "0_0.res"),
            ),
            false,
          );
      } finally {
        for (const method of [read, exists, inspect]) method.mock.restore();
        syncBuiltinESMExports();
      }
      for (const file of [
        engine,
        pack,
        join(city, "views.json"),
        join(game, "0_0.res"),
        join(game, "motor.wav"),
      ]) {
        await rename(file, file + ".away");
        assert.equal(await available(), false);
        await rename(file + ".away", file);
        assert.equal(await available(), true);
      }
      await writeCity("world.json", { ...world, version: 2 });
      assert.equal(await available(), false);
      await writeCity("world.json", world);
      assert.equal(await available(), true);
      await writeCity("free-roam.json", { ...catalog, navigation: ["0_1"] });
      assert.equal(await available(), false);
      await writeCity("free-roam.json", catalog);
      assert.equal(await available(), true);
      assert.equal(existsSync(join(root, "arguments")), false);
    },
  );

  await t.test(
    "a linked resource disappearing outside the gameplay directory is detected",
    async () => {
      const file = join(game, "0_0.res");
      const target = join(root, "external.res");
      await rename(file, target);
      await symlink(target, file);
      assert.equal((await request({}, roamRoute, "GET")).body.available, true);
      await rename(target, target + ".away");
      assert.equal((await request({}, roamRoute, "GET")).body.available, false);
      await rename(target + ".away", file);
      assert.equal((await request({}, roamRoute, "GET")).body.available, true);
    },
  );

  await t.test(
    "reports an unreadable owner without starting another game",
    async () => {
      await mkdir(lock);
      try {
        await writeFile(join(lock, "invalid-owner"), "");
        const launch = await request();
        assert.equal(launch.status, 503);
        assert.match(launch.body.error, /session directory/i);
        assert.equal(existsSync(join(root, "arguments")), false);
      } finally {
        await rm(lock, { recursive: true, force: true });
      }
    },
  );

  await t.test(
    "cancels before the child starts while checking the local pack",
    async () => {
      const pending = request({ "x-game-vehicle": "suv" });
      assert.equal(state().stage, "engine");
      assert.equal(state().vehicle, "suv");
      const cancel = await request({ "x-game-action": "cancel" });
      assert.equal(cancel.status, 200);
      assert.equal((await pending).status, 200);
      await stopped();
      assert.equal(state().error, null);
      assert.equal(existsSync(join(root, "arguments")), false);
    },
  );

  await t.test(
    "passes typed flags and refuses cancellation after play begins",
    async () => {
      await scenario("play");
      const launch = await request({
        "x-game-vehicle": "pickup",
        "x-game-graphics": "ultra",
        "content-length": "0",
      });
      assert.equal(launch.status, 202);
      assert.equal(launch.headers["Cache-Control"], "no-store");
      await waitUntil(() => state().stage === "playable");
      const args = JSON.parse(await readFile(join(root, "arguments"), "utf8"));
      assert.deepEqual(args.slice(2), [
        "res://free_roam/game.tscn",
        "--",
        "--vehicle=pickup",
        "--graphics=ultra",
      ]);
      const { body } = await request({}, roamRoute, "GET");
      assert.equal(body.vehicle, "pickup");
      assert.equal(body.graphics, "ultra");
      assert.equal(body.elapsedMs, 83);
      assert.equal(body.unwanted, undefined);
      assert.equal((await request({ "x-game-action": "cancel" })).status, 409);
      assert.equal((await request()).status, 200);
      assert.equal(state().running, "roam");
    },
  );

  await t.test(
    "two launchers share one instance and cancellation cleans the lock",
    async () => {
      await scenario("loading");
      assert.equal((await request()).status, 202);
      await waitUntil(() => state().stage === "world");
      assert.equal(state().elapsedMs, undefined);
      assert.equal(state().vehicle, "sedan");
      assert.equal(state().graphics, "auto");
      const sessionUrl = new URL("../scripts/session.mjs", import.meta.url);
      const { stdout } = await execute(process.execPath, [
        "--input-type=module",
        "-e",
        `
      const { startGame, stopGame } = await import(process.argv[1]);
      const root = process.argv[2];
      console.log(await startGame({root, engine:process.argv[3], project:root, mode:"city"}));
      stopGame();
    `,
        sessionUrl.href,
        root,
        engine,
      ]);
      assert.equal(stdout.trim(), "200");
      assert.equal((await request({ "x-game-action": "cancel" })).status, 200);
      await stopped();
      assert.equal(state().error, null);
      assert.equal(state().stage, undefined);
    },
  );

  await t.test(
    "rejects broken assets and allows retry after a repair",
    async () => {
      await writeCity("world.json", { ...world, cityPack: "../untrusted.pck" });
      assert.equal((await request({}, cityRoute)).status, 503);
      await writeCity("world.json", world);
      await writeFile(pack, "changed bytes");
      assert.equal((await request()).status, 503);
      assert.match(state().error, /damaged|outdated/i);
      await writeFile(pack, packContents);
      await writeCity("free-roam.json", {
        ...catalog,
        directory: "roam-../escape",
      });
      assert.equal((await request()).status, 503);
      await writeCity("free-roam.json", {
        ...catalog,
        sha256: { "../world.json": digest("x") },
      });
      assert.equal((await request()).status, 503);
      await writeCity("free-roam.json", { ...catalog, sha256: {} });
      assert.equal((await request()).status, 503);
      await writeCity("free-roam.json", catalog);
      await writeFile(join(game, "motor.wav"), "truncated");
      assert.equal((await request()).status, 503);
      await writeFile(join(game, "motor.wav"), "motor.wav");
      await scenario("exit");
      assert.equal((await request()).status, 202);
      await stopped();
      assert.equal(state().error, null);
    },
  );

  await t.test(
    "reaps a stale owner, surfaces an unexpected exit and unlocks",
    async () => {
      const { stdout } = await execute(process.execPath, ["-p", "process.pid"]);
      await mkdir(lock);
      await writeFile(join(lock, stdout.trim() + "-roam"), "");
      await scenario("crash");
      assert.equal((await request()).status, 202);
      await stopped();
      assert.match(state().error, /unexpectedly/i);
    },
  );

  await t.test("startup timeout terminates the loading child", async (t) => {
    const schedule = globalThis.setTimeout;
    let expire;
    t.mock.method(globalThis, "setTimeout", (callback, ms, ...args) => {
      if (ms === 90000) expire = callback;
      return schedule(callback, ms, ...args);
    });
    await scenario("loading");
    assert.equal((await request()).status, 202);
    await waitUntil(() => state().stage === "world");
    assert.equal(typeof expire, "function");
    expire();
    await stopped();
    assert.match(state().error, /too long/i);
  });

  await t.test(
    "only the launching tab can drive, read framed images, reconnect and exit",
    async (t) => {
      // Exercise both halves of the bridge with fake bytes, never a real engine.
      const server = createServer(gamingRequest);
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      t.after(() => {
        server.close();
        server.closeAllConnections();
      });
      const origin = "http://127.0.0.1:" + server.address().port;
      const launch = {
        "x-game-action": "play",
        "x-game-theme": "light",
        "x-game-graphics": "cinematic",
      };
      await scenario("embedded");
      const before = (await request({}, roamRoute, "GET")).body;
      assert.equal(before.supportsPlayer, true);
      assert.equal(before.muted, undefined);
      assert.equal(
        (await request({}, cityRoute, "GET")).body.supportsPlayer,
        undefined,
      );
      const initial = await request(launch);
      assert.equal(initial.status, 202);
      const token = initial.body.playerToken;
      assert.match(token, /^[a-f0-9]{64}$/);
      assert.equal(initial.body.embedded, true);
      assert.equal(initial.body.muted, false);
      await waitUntil(() => state().stage === "playable");
      const args = JSON.parse(await readFile(join(root, "arguments"), "utf8"));
      assert.equal(args[0], "--disable-render-loop");
      assert.equal(state().graphics, "cinematic");
      for (const info of [
        state(),
        (await request(launch)).body,
        (await request({}, roamRoute, "GET")).body,
      ]) {
        assert.equal(info.playerToken, undefined);
        assert.equal(info.secret, undefined);
      }
      const frames = { "x-game-action": "frames", "x-game-token": token };
      for (const key of [undefined, "0".repeat(64)]) {
        assert.equal(
          (await request({ ...frames, "x-game-token": key })).status,
          403,
        );
      }
      const input = (commands) =>
        request({
          "x-game-action": "input",
          "x-game-token": token,
          "x-game-input": JSON.stringify(commands),
        });
      for (const invalid of [
        [],
        [["pointer", 1280, 0, -1]],
        [["pointer", 1.5, 0, 1]],
        [["key", "Esc\n", true]],
        [["key", "KeyW", 1]],
        [["mute", 0]],
        [["exit", "now"]],
        Array(33).fill(["pause"]),
      ])
        assert.equal((await input(invalid)).status, 400);
      const commands = [
        ["key", "KeyW", true],
        ["pointer", 1279, 719, -1],
        ["mute", true],
      ];
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(origin + roamRoute, {
          method: "POST",
          headers: { origin, ...frames },
          signal: AbortSignal.timeout(3000),
        });
        assert.equal(response.status, 200);
        assert.equal(
          response.headers.get("content-type"),
          "application/octet-stream",
        );
        assert.equal((await input(commands)).status, 204);
        const reader = response.body.getReader();
        const bytes = [];
        while (bytes.length < 9) bytes.push(...(await reader.read()).value);
        assert.deepEqual(bytes, [0, 0, 0, 5, 255, 216, 7, 255, 217]);
        assert.deepEqual(
          JSON.parse(await readFile(join(root, "input"), "utf8")),
          commands,
        );
        await reader.cancel();
        await waitUntil(() => existsSync(join(root, "blur")));
        assert.equal((await request({}, roamRoute, "GET")).body.muted, true);
      }
      assert.equal((await input([["mute", false]])).status, 204);
      assert.equal(state().muted, false);
      assert.equal((await input([["exit"]])).status, 204);
      await stopped();
      assert.equal(state().error, null);
      assert.equal(state().muted, undefined);
      assert.equal((await request(frames)).status, 403);
    },
  );

  await t.test(
    "bounds repeated checks and permits a new attempt after a minute",
    async (t) => {
      const { startGame } = await import("../scripts/session.mjs?rate-test");
      const start = () =>
        startGame({ root, mode: "city", engine, project: root });
      let time = 100000;
      t.mock.method(Date, "now", () => time);
      await writeFile(pack, "invalid");
      for (let n = 0; n < 12; n++) assert.equal(await start(), 503);
      assert.equal(await start(), 429);
      time += 60001;
      assert.equal(await start(), 503);
    },
  );
});

test("a lost web launch response retires its credential and stops a stranded child", async (t) => {
  const { openPlayer } = await import("../scripts/web-player.mjs");
  const schedule = globalThis.setTimeout;
  const timers = new Map();
  t.mock.method(globalThis, "setTimeout", (callback, ms, ...args) => {
    timers.set(ms, callback);
    return schedule(callback, ms, ...args);
  });
  const token = "7".repeat(64);
  const stop = t.mock.fn();
  const player = await openPlayer({ token, theme: "dark" }, stop);
  t.after(() => player.close());
  assert.equal(player.authorize(token), true);
  timers.get(8000)();
  assert.equal(player.authorize(token), false);
  timers.get(2500)();
  assert.equal(stop.mock.callCount(), 1);
});
