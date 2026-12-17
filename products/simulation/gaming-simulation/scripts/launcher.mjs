import {
  cancelLaunch,
  gameState,
  qualities,
  roamFiles,
  sessionPlayer,
  startGame,
  vehicles,
} from "./session.mjs";
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../native/", import.meta.url));
// Never auto-select a work-in-progress bake. The installer marks a tested
// profile ready on this Mac. Explicit overrides continue to isolate QA runs.
export function installedRoot(base, override) {
  if (override) return override;
  const downloaded = join(base, "profiles/downloaded");
  if (existsSync(join(downloaded, ".installed"))) return downloaded;
  const city = join(base, "profiles/full-city");
  return existsSync(join(city, ".installed")) ? city : base;
}

const root = installedRoot(
  join(homedir(), "Library/Application Support/SherpAI/Gaming Simulation"),
  process.env.SHERPAI_GAME_DATA,
);
const engine =
  process.env.SHERPAI_GODOT ||
  join(root, "tools/Godot.app/Contents/MacOS/Godot");
export const gameRoute = "/local-games/gaming-simulation";
export const cityRoute = gameRoute + "/ann-arbor";
export const roamRoute = gameRoute + "/free-roam";

function trackAvailable() {
  try {
    const fixture = join(root, "fixture-v1");
    const catalog = JSON.parse(
      readFileSync(join(fixture, "catalog.json"), "utf8"),
    );
    return (
      existsSync(engine) &&
      existsSync(join(fixture, "engine.wav")) &&
      catalog.version === 1 &&
      catalog.crs === "EPSG:32617" &&
      catalog.chunks.length === 12 &&
      catalog.chunks.every(
        (chunk, index) =>
          chunk.file ===
            "chunks/17N_500000_" + (4600000 + index * 32) + ".scn" &&
          existsSync(join(fixture, chunk.file)),
      )
    );
  } catch {
    return false;
  }
}

function cityAvailable(manifest) {
  try {
    const directory = join(root, "ann-arbor");
    manifest ??= JSON.parse(
      readFileSync(join(directory, "world.json"), "utf8"),
    );
    const keys = Object.keys(manifest.chunks);
    if (manifest.cityPack !== undefined) {
      return (
        existsSync(engine) &&
        manifest.version === 1 &&
        manifest.crs === "EPSG:32617" &&
        keys.length > 0 &&
        keys.every((key) => /^-?\d+_-?\d+$/.test(key)) &&
        /^city-[a-f0-9]{64}\.pck$/.test(manifest.cityPack) &&
        existsSync(join(directory, "views.json")) &&
        existsSync(join(directory, "native", manifest.cityPack))
      );
    }
    const textures = JSON.parse(
      readFileSync(join(directory, "native/textures.json"), "utf8"),
    );
    return (
      existsSync(engine) &&
      existsSync(join(directory, "views.json")) &&
      existsSync(join(directory, "native/sky.res")) &&
      Array.isArray(textures) &&
      textures.length > 0 &&
      textures.every(
        (key) =>
          /^[0-9a-f]{64}$/.test(key) &&
          existsSync(join(directory, "native/textures", key + ".res")),
      ) &&
      manifest.version === 1 &&
      manifest.crs === "EPSG:32617" &&
      keys.length > 0 &&
      keys.every(
        (key) =>
          /^-?\d+_-?\d+$/.test(key) &&
          [".scn", "-far.scn"].every((suffix) =>
            existsSync(join(directory, "native", key + suffix)),
          ),
      )
    );
  } catch {
    return false;
  }
}

// The status poll shares the event loop with the frame stream. For a packed
// city, the flat gameplay directory changes whenever a required name changes.
// Keep only a positive GET result. Every launch still checks all files and
// startGame verifies their digests independently.
let ready;
function revision(path) {
  const { dev, ino, size, ctimeNs, mtimeNs } = statSync(path, { bigint: true });
  return [dev, ino, size, ctimeNs, mtimeNs].join(":");
}

function roamAvailable(poll = false) {
  try {
    const dir = join(root, "ann-arbor");
    const manifest = join(dir, "world.json");
    const file = join(dir, "free-roam.json");
    const catalogs = poll && revision(manifest) + "/" + revision(file);
    if (
      poll &&
      ready?.catalogs === catalogs &&
      revision(ready.folder) === ready.generation
    )
      return (
        existsSync(engine) &&
        existsSync(join(dir, "views.json")) &&
        existsSync(ready.pack)
      );

    const world = JSON.parse(readFileSync(manifest, "utf8"));
    if (!cityAvailable(world)) return false;
    const catalog = JSON.parse(readFileSync(file, "utf8"));
    if (
      catalog.version !== 1 ||
      catalog.cityPack !== world.cityPack ||
      !/^roam-[a-zA-Z0-9_-]+$/.test(catalog.directory) ||
      !Array.isArray(catalog.navigation) ||
      !catalog.navigation.length ||
      !catalog.navigation.every((key) => Object.hasOwn(world.chunks, key))
    )
      return false;
    const folder = join(dir, catalog.directory);
    const generation = poll && world.cityPack && revision(folder);
    let cacheable = !!generation;
    const present = (name) => {
      const path = join(folder, name);
      // A symlink target could disappear without changing this directory.
      if (cacheable && lstatSync(path).isFile()) return true;
      cacheable = false;
      return existsSync(path);
    };
    if (
      !catalog.navigation.every((key) => present(key + ".res")) ||
      !roamFiles.every(present)
    )
      return false;
    if (cacheable)
      ready = {
        catalogs,
        folder,
        generation,
        pack: join(dir, "native", world.cityPack),
      };
    return true;
  } catch {
    return false;
  }
}

export async function gamingRequest(req, res) {
  const path = req.url?.split("?", 1)[0];
  if (
    process.env.SHERPAI_DISABLE_GAME === "1" ||
    process.env.VERCEL ||
    ![gameRoute, cityRoute, roamRoute].includes(path)
  ) {
    res.writeHead(404);
    return res.end();
  }
  const city = path === cityRoute;
  const roam = path === roamRoute;
  const available = roam
    ? roamAvailable
    : city
      ? cityAvailable
      : trackAvailable;
  const json = req.headers.accept?.includes("application/json");
  const reply = (status, message, playerToken) => {
    if (json) {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      const state = gameState(root);
      if (status >= 400) state.error = message;
      return res.end(
        JSON.stringify({
          available:
            roam && req.method === "GET" ? roamAvailable(true) : available(),
          ...(roam && { supportsPlayer: true }),
          ...state,
          playerToken,
        }),
      );
    }
    res.writeHead(status, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    });
    res.end(
      '<!doctype html><html lang="en"><meta charset="utf-8"><title>Gaming Simulation · SherpAI</title><main><h1>Gaming Simulation</h1>' +
        message +
        "</main></html>",
    );
  };
  if (req.method === "GET") {
    if (json) return reply(200);
    return reply(
      200,
      (roamAvailable()
        ? '<form method="post" action="' +
          roamRoute +
          '"><button>Drive Ann Arbor · Free Roam</button></form>'
        : "") +
        (cityAvailable()
          ? '<h2>Ann Arbor</h2><p>Explore downtown and Central Campus on a geographic fly-through.</p><form method="post" action="' +
            cityRoute +
            '"><button>Explore Ann Arbor</button></form>'
          : "<p>Prepare the Ann Arbor world to explore the city.</p>") +
        (trackAvailable()
          ? '<h2>Local test track</h2><p>Drive the native Metal prototype.</p><form method="post" action="' +
            gameRoute +
            '"><button>Launch Gaming Simulation</button></form>'
          : "<p>Prepare the local test track to drive.</p>"),
    );
  }
  if (req.method !== "POST") return reply(405, "Method unavailable.");
  if (
    req.headers.origin !== "http://" + req.headers.host ||
    req.headers["sec-fetch-site"] === "cross-site"
  )
    return reply(403, "A same-origin local launch is required.");
  if (
    req.headers["transfer-encoding"] ||
    Number(req.headers["content-length"] ?? 0) !== 0
  )
    return reply(413, "Launch requests must be empty.");
  const vehicle = req.headers["x-game-vehicle"];
  const graphics = req.headers["x-game-graphics"];
  const action = req.headers["x-game-action"];
  const theme = req.headers["x-game-theme"];
  const input = req.headers["x-game-input"];
  const token = req.headers["x-game-token"];
  if (action === "frames" || action === "input") {
    if (
      !roam ||
      vehicle !== undefined ||
      graphics !== undefined ||
      theme !== undefined ||
      (action === "frames" && input !== undefined)
    )
      return reply(400, "Unknown player command.");
    const player = sessionPlayer(token);
    if (!player)
      return reply(403, "This player session is no longer available.");
    if (action === "frames") return player.frames(res);
    res.writeHead(player.input(input), { "Cache-Control": "no-store" });
    return res.end();
  }
  if (
    token !== undefined ||
    input !== undefined ||
    (theme !== undefined &&
      (action !== "play" || !["light", "dark"].includes(theme))) ||
    (action === "play" && (!roam || !json))
  )
    return reply(400, "Unknown player command.");
  if (action !== undefined && action !== "play") {
    if (
      action !== "cancel" ||
      !roam ||
      vehicle !== undefined ||
      graphics !== undefined
    )
      return reply(400, "Unknown game command.");
    if (!cancelLaunch()) return reply(409, "Startup has already finished.");
    return reply(200, "Closing the game.");
  }
  if (
    (vehicle !== undefined && (!roam || !vehicles.includes(vehicle))) ||
    (graphics !== undefined && (!roam || !qualities.includes(graphics)))
  )
    return reply(400, "Choose a listed vehicle or graphics preset.");
  if (!available())
    return reply(503, "The selected world or local engine is missing.");
  // Only a successful new launch gets a tab credential. Status polling and
  // duplicate launch requests must never disclose it.
  const player =
    action === "play"
      ? { token: randomBytes(32).toString("hex"), theme: theme ?? "dark" }
      : undefined;
  const status = await startGame({
    engine,
    project,
    root,
    mode: roam ? "roam" : city ? "city" : "track",
    vehicle,
    graphics,
    player,
  });
  if (status === 429)
    return reply(status, "Too many launches. Wait a minute before retrying.");
  if (status === 503)
    return reply(status, gameState(root).error || "The game could not start.");
  return reply(
    status,
    status === 202
      ? "The local game window is opening. Press Esc for controls."
      : "The game window is already open.",
    status === 202 ? player?.token : undefined,
  );
}
