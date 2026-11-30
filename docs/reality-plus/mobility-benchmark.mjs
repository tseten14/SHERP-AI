// Run from any directory with the repository's Node 26 dependencies installed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const baseline = "f956c56570881835374ae1e779ff3805d631c48f";
const root = fileURLToPath(new URL("../../", import.meta.url));
const sources = { before: new Map(), after: new Map() };
const prefix = "apps/web/src/";
const virtual = (version, file) => "bench://" + version + "/" + prefix + file;
// Transpile the actual files from each revision in isolation. Setup is outside the timers.
registerHooks({
  resolve(id, context, next) {
    if (id.startsWith("bench:")) return { url: id, shortCircuit: true };
    if (!context.parentURL?.startsWith("bench:")) return next(id, context);
    const parent = new URL(context.parentURL);
    if (id.startsWith(".") || id.startsWith("@/")) {
      const url = id.startsWith("@/")
        ? new URL(virtual(parent.host, id.slice(2)))
        : new URL(id, parent);
      if (!url.pathname.match(/\.(ts|json)$/)) url.pathname += ".ts";
      return { url: url.href, shortCircuit: true };
    }
    return next(id, { ...context, parentURL: import.meta.url });
  },
  load(url, context, next) {
    if (!url.startsWith("bench:")) return next(url, context);
    const u = new URL(url),
      file = u.pathname.slice(1);
    const source =
      u.host === "before"
        ? execFileSync("git", ["show", baseline + ":" + file], {
            cwd: root,
            encoding: "utf8",
          })
        : readFileSync(root + file, "utf8");
    sources[u.host].set(file, source);
    const js = file.endsWith(".json")
      ? "export default " + source
      : ts.transpileModule(source, {
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
          },
        }).outputText;
    return { format: "module", source: js, shortCircuit: true };
  },
});
const folders = [
  "features/realworld/ground-vehicle",
  "features/realworld/physics",
  "features/realworld/terrain",
  "features/realworld/simulation-clock",
  "components/navigation/vehicle/dynamics",
  "components/navigation/vehicle/motion",
];
const grid = { size: 480, steps: 160, heights: new Float32Array(161 * 161) };
for (let r = 0; r <= 160; r++)
  for (let c = 0; c <= 160; c++) {
    const x = c * 6 - 480,
      z = r * 6 - 480;
    grid.heights[r * 161 + c] =
      0.016 * x - 0.012 * z + 1.6 * Math.sin(x / 95) * Math.cos(z / 85);
  }
const structures = [];
for (let r = -8; r <= 8; r++)
  for (let c = -8; c <= 8; c++) {
    const x = 48 * c + 22,
      z = 48 * r + 23;
    structures.push({
      rings: [
        [
          [x, z],
          [x + 13, z],
          [x + 13, z + 18],
          [x, z + 18],
        ],
      ],
      bottom: -25,
      top: 40,
    });
  }
async function code(version) {
  const get = (f) => import(virtual(version, f + ".ts"));
  const [
    { driveStep },
    { Physics },
    { surfaceAt },
    { SimulationClock },
    { defaultTuning },
    { parkedMotion },
  ] = await Promise.all(folders.map(get));
  const profileFor =
    version === "after"
      ? (await get("features/realworld/player-vehicle")).playerProfile
      : () => undefined;
  const physics = new Physics(structures);
  return {
    driveStep,
    SimulationClock,
    defaultTuning,
    parkedMotion,
    profileFor,
    space: {
      ground: (x, z) => surfaceAt(grid, x, z),
      contains: (x, z) => Math.max(Math.abs(x), Math.abs(z)) < grid.size,
      blocked: physics.blocked.bind(physics),
    },
  };
}
const before = await code("before"),
  after = await code("after");
const phases = [
  [5, 1, 0, false],
  [3, 1, 0.65, false],
  [2, 1, -0.72, false],
  [2, 0, 0, false],
  [3, 0, 0, true],
  [3, -1, -0.45, false],
  [2, 0, 0, true],
  [5, 1, 0.21, false],
  [3, 1, -0.42, false],
  [2, 0, 0, true],
];
const commands = phases.flatMap(([s, throttle, steering, brake]) =>
  Array(s * 60).fill({
    throttle,
    steering,
    brake,
    signal: Math.sign(steering),
    limit: 15.65,
  }),
);
const runSeconds = commands.length / 60;
function run(engine, id, frameSteps, trace) {
  const clock = new engine.SimulationClock(),
    p = engine.profileFor(id);
  let pose = { x: 0, y: engine.space.ground(0, 0), z: 0, yaw: 0 },
    motion = { ...engine.parkedMotion };
  let trailer = 0,
    steps = 0,
    frames = 0,
    seconds = 0,
    contacts = 0,
    reverse = 0,
    moving = 0;
  function tick(dt) {
    const r = engine.driveStep(
      pose,
      motion,
      commands[steps],
      engine.defaultTuning,
      engine.space,
      dt,
      p,
      0.9,
      trailer,
    );
    pose = r.pose;
    motion = r.motion;
    trailer = r.trailerYaw ?? pose.yaw;
    steps++;
    contacts += Number(r.contact);
    reverse += Number(motion.speed < -0.01);
    moving += Number(Math.abs(motion.speed) > 0.01);
    if (trace)
      trace.push([pose.x, pose.y, pose.z, pose.yaw, motion.speed, trailer]);
  }
  while (seconds < runSeconds - 1e-9) {
    const dt = Math.min(
      runSeconds - seconds,
      frameSteps[frames++ % frameSteps.length],
    );
    clock.advance(dt, tick);
    seconds += dt;
  }
  assert.equal(steps, commands.length);
  return { steps, frames, contacts, reverse, moving, travel: motion.travel };
}
const cases = [
  ["baselineSedan", before, "sedan"],
  ["sedan", after, "sedan"],
  ["boxTruck", after, "box-truck"],
  ["semi", after, "semi"],
];
const cadences = {
  hz30: [1 / 30],
  hz60: [1 / 60],
  hz120: [1 / 120],
  irregular: [0.008, 0.019, 0.043, 0.012, 0.061, 0.016, 0.005, 0.034],
};
const cadence = {};
for (const [name, engine, id] of cases) {
  const reference = [];
  run(engine, id, cadences.hz60, reference);
  cadence[name] = {};
  for (const [rate, frames] of Object.entries(cadences)) {
    const trace = [],
      summary = run(engine, id, frames, trace);
    const maxDelta = Array(6).fill(0);
    trace.forEach((row, i) =>
      row.forEach(
        (v, j) =>
          (maxDelta[j] = Math.max(maxDelta[j], Math.abs(v - reference[i][j]))),
      ),
    );
    assert.deepEqual(maxDelta, [0, 0, 0, 0, 0, 0]);
    cadence[name][rate] = { ...summary, maxAbsDifferenceVs60Hz: maxDelta };
  }
}
const rounds = 15,
  trips = 48,
  warmups = 5;
const runs = cases.flatMap(([name, engine, id]) =>
  Object.entries(cadences).map(([cadenceName, frameSteps]) => ({
    name: name + "/" + cadenceName,
    engine,
    id,
    frameSteps,
  })),
);
const samples = Object.fromEntries(runs.map((r) => [r.name, []]));
for (let round = -warmups; round < rounds; round++) {
  for (let i = 0; i < runs.length; i++) {
    const { name, engine, id, frameSteps } =
      runs[(round + warmups + i) % runs.length];
    const cpu = process.threadCpuUsage(),
      wall = performance.now();
    for (let n = 0; n < trips; n++) run(engine, id, frameSteps);
    const us = process.threadCpuUsage(cpu),
      ticks = trips * commands.length;
    if (round >= 0)
      samples[name].push({
        threadCpuUsPerTick: (us.user + us.system) / ticks,
        elapsedUsPerTick: ((performance.now() - wall) * 1000) / ticks,
      });
  }
}
const summarize = (rows, k) => {
  const v = rows.map((x) => x[k]).sort((a, b) => a - b);
  return {
    min: v[0],
    median: v[Math.floor(v.length / 2)],
    p90: v[Math.ceil(v.length * 0.9) - 1],
    max: v.at(-1),
  };
};
const statistics = Object.fromEntries(
  Object.entries(samples).map(([k, v]) => [
    k,
    {
      threadCpuUsPerTick: summarize(v, "threadCpuUsPerTick"),
      elapsedUsPerTick: summarize(v, "elapsedUsPerTick"),
    },
  ]),
);
const digest = (files) =>
  createHash("sha256")
    .update(
      [...files]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([f, s]) => f + "\0" + s)
        .join("\0"),
    )
    .digest("hex");
console.log(
  JSON.stringify(
    {
      generated: new Date().toISOString(),
      baseline,
      loadedSourceSHA256: {
        before: digest(sources.before),
        after: digest(sources.after),
      },
      node: process.version,
      cpu: os.cpus()[0].model,
      arch: os.arch(),
      platform: os.platform(),
      osRelease: os.release(),
      rounds,
      tripsPerRound: trips,
      warmupRounds: warmups,
      stepsPerTrip: commands.length,
      structures: structures.length,
      fixture:
        "Synthetic sloped 161-by-161 terrain grid sampled by the production terrain sampler and RBush rectangular buildings. Indexed collision queries enabled; constant dry grip. No ambient actors, tile streaming, GPU or surveyed-deck queries.",
      cadencePatternSeconds: cadences,
      traceOrder: ["x", "y", "z", "yaw", "speed", "trailerYaw"],
      cadence,
      statistics,
      samples,
    },
    null,
    2,
  ),
);
