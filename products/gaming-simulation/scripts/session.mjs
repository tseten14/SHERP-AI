import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { openPlayer } from "./web-player.mjs";

export const vehicles = ["sedan", "suv", "pickup"];
export const qualities = [
  "auto",
  "low",
  "medium",
  "high",
  "ultra",
  "cinematic",
];
export const roamFiles = [
  "sedan-detail-far.scn",
  "suv-far.scn",
  "pickup-far.scn",
  "roads.json",
  "sedan-detail.scn",
  "suv.scn",
  "pickup.scn",
  "walker.scn",
  "hiker.scn",
  "pedestrian.scn",
  "motor.wav",
  "horn.wav",
  "wind.wav",
  "rain.wav",
  "shift.wav",
  "impact.wav",
  "tire.wav",
];
const starting = ["engine", "vehicle", "world"];
const stages = [...starting, "playable", "paused", "exiting", "failed"];
const prefsDir = join(
  homedir(),
  "Library/Application Support/Godot/app_userdata/SherpAI Gaming Simulation",
);

function savedSettings(root) {
  const prefsPath = join(
    prefsDir,
    root.endsWith("/profiles/liberty") || existsSync(join(root, ".liberty"))
      ? "liberty.cfg"
      : "free-roam.cfg",
  );
  try {
    const settings =
      readFileSync(prefsPath, "utf8")
        .split(/^\[game\]\s*$/m)[1]
        ?.split(/^\[/m)[0] ?? "";
    const vehicle = Number(settings.match(/^vehicle=([012])$/m)?.[1]);
    const graphics = Number(settings.match(/^graphics=(-1|[0-4])$/m)?.[1]);
    return {
      vehicle: vehicles[vehicle] ?? "sedan",
      graphics: qualities[graphics + 1] ?? "auto",
    };
  } catch {
    return { vehicle: "sedan", graphics: "auto" };
  }
}

// A directory containing a unique owner file is published atomically. The
// website and offline launcher can run in separate Node processes.
function owner(root) {
  const lock = join(root, ".playing");
  let names;
  try {
    names = readdirSync(lock);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  if (!names.length) return null;
  const match = /^(\d+)-(roam|track|city)$/.exec(names[0]);
  if (!match) throw new Error("Invalid session owner");
  try {
    process.kill(Number(match[1]), 0);
    return match[2];
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
    release(lock, names[0]);
    return null;
  }
}

function release(directory, name) {
  try {
    unlinkSync(join(directory, name));
    rmdirSync(directory);
  } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "ENOTEMPTY") throw error;
  }
}

function claim(root, mode) {
  const lock = join(root, ".playing");
  const tmp = mkdtempSync(join(root, ".launch-"));
  let name = process.pid + "-" + mode;
  try {
    writeFileSync(join(tmp, name), "", { mode: 0o600 });
    renameSync(tmp, lock);
    return {
      running(pid) {
        const childName = pid + "-" + mode;
        renameSync(join(lock, name), join(lock, childName));
        name = childName;
      },
      release: () => release(lock, name),
    };
  } catch (error) {
    release(tmp, name);
    if (error.code === "ENOTEMPTY" || error.code === "EEXIST") return null;
    throw error;
  }
}

async function checksum(file) {
  const hash = createHash("sha256");
  for await (const block of createReadStream(file)) hash.update(block);
  return hash.digest("hex");
}

async function verifyAssets(root, mode) {
  if (mode === "track") return;
  const dir = join(root, "ann-arbor");
  const manifest = join(dir, "world.json");
  const snapshot = readFileSync(manifest, "utf8");
  const world = JSON.parse(snapshot);
  if (world.cityPack) {
    if (!/^city-[a-f0-9]{64}\.pck$/.test(world.cityPack))
      throw new Error("Invalid pack");
    const actual = await checksum(join(dir, "native", world.cityPack));
    if ("city-" + actual + ".pck" !== world.cityPack)
      throw new Error("Invalid checksum");
  }
  if (readFileSync(manifest, "utf8") !== snapshot)
    throw new Error("The city changed");
  if (mode !== "roam") return;
  const file = join(dir, "free-roam.json");
  const original = readFileSync(file, "utf8");
  const catalog = JSON.parse(original);
  if (
    catalog.cityPack !== world.cityPack ||
    !/^roam-[a-zA-Z0-9_-]+$/.test(catalog.directory)
  )
    throw new Error("Incompatible catalog");
  const required = [
    ...roamFiles,
    ...catalog.navigation.map((key) => key + ".res"),
  ];
  if (
    !world.cityPack ||
    !catalog.sha256 ||
    required.length !== Object.keys(catalog.sha256).length
  )
    throw new Error("Incomplete catalog");
  for (const name of required) {
    const expected = catalog.sha256[name];
    if (!/^[a-zA-Z0-9_-]+\.(scn|res|wav|json)$/.test(name))
      throw new Error("Invalid asset");
    if ((await checksum(join(dir, catalog.directory, name))) !== expected)
      throw new Error("Invalid checksum");
  }
  if (
    readFileSync(manifest, "utf8") !== snapshot ||
    readFileSync(file, "utf8") !== original
  )
    throw new Error("The catalog changed");
}

let active;
let failure;
const attempts = [];

export function gameState(root) {
  let running;
  try {
    running = active?.mode ?? owner(root);
  } catch {
    return { running: null, error: "Check the local game session directory." };
  }
  return {
    running,
    error: failure ?? null,
    ...savedSettings(root),
    ...(active?.embedded && {
      embedded: true,
      muted: active.player?.muted ?? false,
    }),
    ...active?.telemetry,
  };
}

export function sessionPlayer(token) {
  if (active?.player?.authorize(token)) return active.player;
}

export function cancelLaunch() {
  if (!active || !starting.includes(active.telemetry.stage)) return false;
  active.cancelled = true;
  active.telemetry.stage = "exiting";
  active.child?.kill("SIGTERM");
  return true;
}

export function stopGame() {
  if (!active) return;
  active.cancelled = true;
  active.child?.kill("SIGTERM");
}

export async function startGame({
  engine,
  project,
  root,
  mode,
  vehicle,
  graphics,
  player,
}) {
  try {
    if (active || owner(root)) return 200;
  } catch {
    return 503;
  }
  const now = Date.now();
  while (attempts.length && attempts[0] <= now - 60000) attempts.shift();
  if (attempts.length >= 12) return 429;
  let relinquish;
  try {
    relinquish = claim(root, mode);
  } catch {
    failure = "Check write access to the local game folder.";
    return 503;
  }
  if (!relinquish) return 200;
  attempts.push(now);
  const session = {
    mode,
    embedded: !!player,
    telemetry:
      mode === "roam"
        ? {
            stage: "engine",
            ...(vehicle && { vehicle }),
            ...(graphics && { graphics }),
          }
        : {},
  };
  active = session;
  failure = null;
  function finish(message) {
    if (active !== session) return;
    clearTimeout(session.timeout);
    session.player?.close();
    if (message && !session.cancelled) failure = message;
    active = undefined;
    relinquish.release();
  }
  try {
    await verifyAssets(root, mode);
  } catch {
    finish(
      "Local game files are damaged or outdated. Prepare the world again, then retry.",
    );
    return 503;
  }
  if (session.cancelled) {
    finish();
    return 200;
  }
  const args = ["--path", project];
  if (mode === "roam") {
    args.push("res://free_roam/game.tscn");
    if (vehicle || graphics) args.push("--");
    if (vehicle) args.push("--vehicle=" + vehicle);
    if (graphics) args.push("--graphics=" + graphics);
  }
  if (mode === "city") args.push("res://ann_arbor/world.tscn");
  try {
    if (player) {
      session.player = await openPlayer(player, () => {
        if (active === session) stopGame();
      });
      if (session.cancelled) {
        finish();
        return 200;
      }
      args.unshift("--disable-render-loop");
    }
    const child = spawn(engine, args, {
      stdio: ["ignore", "pipe", "ignore"],
      env: {
        HOME: homedir(),
        PATH: "/usr/bin:/bin",
        SHERPAI_GAME_DATA: root,
        ...session.player?.env,
      },
    });
    session.child = child;
    if (mode === "roam")
      session.timeout = setTimeout(() => {
        if (active === session && starting.includes(session.telemetry.stage)) {
          failure =
            "The game took too long to load. Check the local installation and retry.";
          child.kill("SIGTERM");
        }
      }, 90000).unref();
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      if (
        !line.startsWith("SHERPAI_GAME ") ||
        line.length > 1024 ||
        session.cancelled
      )
        return;
      try {
        const event = JSON.parse(line.slice("SHERPAI_GAME ".length));
        if (!stages.includes(event.stage)) return;
        const status = { stage: event.stage };
        if (Number.isSafeInteger(event.elapsedMs) && event.elapsedMs >= 0)
          status.elapsedMs = event.elapsedMs;
        if (Number.isSafeInteger(event.firstFrameMs) && event.firstFrameMs >= 0)
          status.firstFrameMs = event.firstFrameMs;
        if (vehicles.includes(event.vehicle)) status.vehicle = event.vehicle;
        if (qualities.includes(event.graphics))
          status.graphics = event.graphics;
        session.telemetry = status;
        if (event.stage === "failed")
          failure =
            "Free Roam could not load its local world. Check the installation and retry.";
      } catch {
        /* Only consume recognized native events. */
      }
    });
    child.once("close", (code, signal) => {
      lines.close();
      finish(
        failure ||
          (code || signal
            ? "The native game closed unexpectedly. Try launching again."
            : null),
      );
    });
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    if (active === session) relinquish.running(child.pid);
    return 202;
  } catch {
    session.child?.kill("SIGTERM");
    finish("The native game could not start.");
    return 503;
  }
}
