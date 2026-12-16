import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("only an activated city changes the default, and explicit profiles win", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "sherpai-profile-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { installedRoot } = await import("../scripts/launcher.mjs?profile");
  const profile = join(root, "profiles/full-city");
  await mkdir(profile, { recursive: true });
  assert.equal(installedRoot(root), root);
  await writeFile(join(profile, ".installed"), "");
  assert.equal(installedRoot(root), profile);
  const downloaded = join(root, "profiles/downloaded");
  await mkdir(downloaded);
  assert.equal(installedRoot(root), profile);
  await writeFile(join(downloaded, ".installed"), "Ann Arbor");
  assert.equal(installedRoot(root), downloaded);
  assert.equal(installedRoot(root, "/explicit"), "/explicit");
});

test("launcher recognizes an installed city pack and earlier loose scenes", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "sherpai-city-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const previousData = process.env.SHERPAI_GAME_DATA;
  const previousEngine = process.env.SHERPAI_GODOT;
  process.env.SHERPAI_GAME_DATA = root;
  process.env.SHERPAI_GODOT = process.execPath;
  t.after(() => {
    for (const [key, value] of [
      ["SHERPAI_GAME_DATA", previousData],
      ["SHERPAI_GODOT", previousEngine],
    ]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const { gamingRequest, cityRoute } = await import("../scripts/launcher.mjs");
  const dir = join(root, "ann-arbor");
  const native = join(dir, "native");
  await mkdir(join(native, "textures"), { recursive: true });
  const write = (file, data = "") => writeFile(join(dir, file), data);
  const hash = "a".repeat(64);
  const pack = "city-" + hash + ".pck";
  const catalog = { version: 1, crs: "EPSG:32617", chunks: { "0_0": {} } };
  const manifest = (extra) =>
    write("world.json", JSON.stringify({ ...catalog, ...extra }));
  async function available() {
    let result;
    await gamingRequest(
      {
        method: "GET",
        url: cityRoute,
        headers: { accept: "application/json" },
      },
      {
        writeHead(code) {
          assert.equal(code, 200);
        },
        end(body) {
          result = JSON.parse(body);
        },
      },
    );
    return result.available;
  }
  await write("views.json", "[]");
  await manifest({ cityPack: pack });
  assert.equal(await available(), false);
  await write("native/" + pack);
  assert.equal(await available(), true);
  await manifest({});
  assert.equal(await available(), false);
  for (const path of [
    "sky.res",
    "0_0.scn",
    "0_0-far.scn",
    "textures/" + hash + ".res",
  ])
    await write("native/" + path);
  await write("native/textures.json", JSON.stringify([hash]));
  assert.equal(await available(), true);
});
