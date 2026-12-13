import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { arch, platform, release } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const root = process.cwd();
const sourceRoot = "apps/web/src";
const baseline = execFileSync(
  "git",
  [
    "rev-parse",
    "--verify",
    "--end-of-options",
    (process.argv.slice(2).find((arg) => arg !== "--turns") ?? "71d95ed") + "^{commit}",
  ],
  { cwd: root, encoding: "utf8" },
).trim();
const samples = 120;
const archive = join(root, "apps/web/map-data/ann-arbor.mbtiles");
if (!existsSync(archive))
  throw Error(
    "Run npm run build from the repository root to prepare the Ann Arbor archive.",
  );

registerHooks({
  resolve(id, context, next) {
    if (id.startsWith("bench:")) return { url: id, shortCircuit: true };
    if (!context.parentURL?.startsWith("bench:")) return next(id, context);
    const parent = new URL(context.parentURL);
    const url = id.startsWith("@/")
      ? new URL("bench://" + parent.host + "/" + id.slice(2))
      : new URL(id, parent);
    if (!url.pathname.endsWith(".ts")) url.pathname += ".ts";
    return { url: url.href, shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.startsWith("bench:")) return next(url, context);
    const { host, pathname } = new URL(url);
    const path = sourceRoot + pathname;
    const source =
      host === "baseline"
        ? execFileSync("git", ["show", baseline + ":" + path], {
            cwd: root,
            encoding: "utf8",
          })
        : readFileSync(join(root, path), "utf8");
    return {
      format: "module",
      source: stripTypeScriptTypes(source),
      shortCircuit: true,
    };
  },
});

const modulePath = "/features/realworld/offline-network.ts";
const { OfflineNetwork: Baseline } = await import(
  "bench://baseline" + modulePath
);
const { OfflineNetwork: Current } = await import(
  "bench://current" + modulePath
);
const { tagsOf } = await import("bench://baseline/features/realworld/geo.ts");
const { depotRailServiceWay } =
  await import("bench://baseline/features/realworld/street-inventory.ts");

// Match the ordered street extraction, access rules, and one-way handling in
// the local offline endpoint. Include parsing in neither construction time.
const db = new DatabaseSync(archive, { readOnly: true });
const streets = [];
const withTurns = process.argv.includes("--turns");
const rules = withTurns
  ? JSON.parse(
      readFileSync(
        join(root, sourceRoot, "features/realworld/turn-rules.json"),
        "utf8",
      ),
    ).ways
  : {};
const turnWays = new Set(Object.keys(rules));
for (const entries of Object.values(rules))
  for (const [, , target] of entries) turnWays.add(target);
for (const row of db
  .prepare("SELECT feature FROM objects WHERE drive=1 ORDER BY id")
  .iterate()) {
  const f = JSON.parse(String(row.feature));
  const tags = tagsOf(f);
  if (
    f.geometry.type !== "LineString" ||
    f.properties.id === depotRailServiceWay ||
    /^(no|private|customers|delivery|agricultural|forestry)$/.test(
      tags.motorcar || tags.motor_vehicle || tags.vehicle || tags.access,
    )
  )
    continue;
  const one = tags.oneway ?? (tags.junction === "roundabout" ? "yes" : "no");
  streets.push([
    f.properties.name ?? "",
    one === "-1" ? -1 : /^(yes|true|1)$/.test(one) ? 1 : 0,
    f.geometry.coordinates,
    ...(turnWays.has(f.properties.id) ? [f.properties.id] : []),
  ]);
}
db.close();

const routes = [
  ["Liberty to State", [-83.7486026, 42.2795872], [-83.7406986, 42.2751609]],
  ["Downtown to North Campus", [-83.7483, 42.2802], [-83.7164, 42.2917]],
  [
    "Michigan Stadium to North Campus",
    [-83.7492, 42.2657],
    [-83.7164, 42.2917],
  ],
  ["West side to Downtown", [-83.7999968, 42.2913658], [-83.7483, 42.2802]],
  ["West side", [-83.7999968, 42.2913658], [-83.819474, 42.295627]],
];

function percentiles(times) {
  const sorted = times.toSorted((a, b) => a - b);
  return Object.fromEntries(
    [0.5, 0.95, 0.99].map((p) => [
      "p" + Math.round(p * 100),
      Number(sorted[Math.ceil(p * sorted.length) - 1].toFixed(3)),
    ]),
  );
}

function measure(actions, iterations) {
  const timings = [[], []];
  for (let i = 0; i < iterations; i++) {
    for (const j of i % 2 ? [1, 0] : [0, 1]) {
      const start = performance.now();
      actions[j]();
      timings[j].push(performance.now() - start);
    }
  }
  return {
    baseline: percentiles(timings[0]),
    current: percentiles(timings[1]),
  };
}

const before = new Baseline(streets);
// Keep all 85 unrestricted parity checks in both modes. Time the five
// unchanged journeys with real restrictions when comparing turn handling.
const unrestricted = new Current(streets);
const after = withTurns ? new Current(streets, rules) : unrestricted;
let turnCheck;
if (withTurns) {
  const start = [-83.733479, 42.2775262];
  const via = [-83.7334774, 42.2774252];
  const end = [-83.7333008, 42.2774283];
  const original = unrestricted.route(start, end);
  const corrected = after.route(start, end);
  assert.deepEqual(original.points, [start, via, end]);
  assert.notDeepEqual(corrected.points.slice(0, 3), original.points);
  assert.ok(corrected.km > 0.1 && corrected.km < 0.4);
  turnCheck = { unrestrictedKm: original.km, restrictedKm: corrected.km };
}
const routers = [before, after];
const expected = routes.map(([, from, to]) => before.route(from, to));
routes.forEach(([, from, to], i) => {
  if (withTurns) assert.deepEqual(unrestricted.route(from, to), expected[i]);
  assert.deepEqual(after.route(from, to), expected[i]);
});
assert.equal(after.size, before.size);

function outcome(router, from, to) {
  try {
    return router.route(from, to);
  } catch (error) {
    return { error: error.message };
  }
}

// Check city-wide connectivity and exact output separately from the pinned
// route timings. Sample actual vertices and include disconnected pairs.
const additionalPairs = 80;
const outcomes = { routes: 0, errors: 0 };
for (let i = 0; i < additionalPairs; i++) {
  const points = streets[(i * 104729 + 801) % streets.length][2];
  const other = streets[(i * 48611 + 2383) % streets.length][2];
  const from = points[0];
  const to = other.at(-1);
  const baselineOutcome = outcome(before, from, to);
  assert.deepEqual(outcome(unrestricted, from, to), baselineOutcome);
  outcomes["error" in baselineOutcome ? "errors" : "routes"]++;
}

for (let i = 0; i < 12; i++) {
  for (const router of routers)
    for (const [, from, to] of routes) router.route(from, to);
}
const routeMetrics = routes.map(([name, from, to], i) => ({
  name,
  nodes: expected[i].points.length,
  km: Number(expected[i].km.toFixed(3)),
  ms: measure(
    routers.map((router) => () => router.route(from, to)),
    samples,
  ),
}));
const construction = [Baseline, Current].map(
  (Network) => () => new Network(streets, rules),
);

function retainedGraphMiB(Network) {
  const sample = Symbol("offline graph memory sample");
  const sizes = [];
  for (let i = 0; i < 3; i++) {
    global.gc();
    const start = process.memoryUsage().heapUsed;
    globalThis[sample] = new Network(streets, rules);
    global.gc();
    const end = process.memoryUsage().heapUsed;
    assert.equal(globalThis[sample].size, before.size);
    delete globalThis[sample];
    sizes.push((end - start) / 1024 ** 2);
  }
  return percentiles(sizes).p50;
}

console.log(
  JSON.stringify(
    {
      baseline,
      environment: {
        node: process.version,
        arch: arch(),
        os: platform(),
        release: release(),
      },
      turnCheck,
      streetPayloadSha256: createHash("sha256")
        .update(JSON.stringify(streets))
        .digest("hex"),
      streets: streets.length,
      vertices: before.size,
      samples,
      additionalParityChecks: outcomes,
      constructionMs: measure(construction, 25),
      retainedGraphMiB: global.gc
        ? {
            baseline: retainedGraphMiB(Baseline),
            current: retainedGraphMiB(Current),
          }
        : undefined,
      routes: routeMetrics,
    },
    null,
    2,
  ),
);
