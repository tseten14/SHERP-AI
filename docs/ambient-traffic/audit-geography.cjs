// Run from an installed checkout with the local app running. No browser is required.
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const sharp = require("sharp");
const sites = require("./geography-sites.json");
const [base = "http://127.0.0.1:3172", output] = process.argv.slice(2);
// Load the unbundled application graph using the checkout's compiler.
require.extensions[".ts"] = (module, filename) => {
  const src = fs.readFileSync(filename, "utf8");
  const js = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const withAlias = js.replace(
    /require\("@\/([^"]+)"\)/g,
    (_, id) =>
      "require(" +
      JSON.stringify(path.resolve(__dirname, "../../apps/web/src", id)) +
      ")",
  );
  module._compile(withAlias, filename);
};
const source = (name) =>
  require(
    path.join(__dirname, "../../apps/web/src/features/realworld", name + ".ts"),
  );
const { geometry } = source("geometry"),
  { elevation, surfaceAt } = source("terrain"),
  { normalizeInventory } = source("validate-inventory");
const { sceneObjects } = source("scene-object"),
  { TrafficNetwork } = source("traffic-network"),
  { Physics } = source("physics");
const { fleet, defaultPopulation } = source("population");
const { rideSurface } = source("ground-vehicle");
const originalFetch = global.fetch;
global.fetch = (url, ...rest) => originalFetch(new URL(url, base), ...rest);
global.createImageBitmap = async (blob) => {
  const { data, info } = await sharp(Buffer.from(await blob.arrayBuffer()))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data, close() {} };
};
global.OffscreenCanvas = class {
  getContext() {
    let data;
    return {
      drawImage(bitmap) {
        data = bitmap.data;
      },
      getImageData() {
        return { data };
      },
    };
  }
};

async function check(name, center) {
  const radius = 250,
    controller = new AbortController();
  const [worldRes, dem] = await Promise.all([
    fetch(
      "/api/realworld/world?center=" + center.join(",") + "&radius=" + radius,
    ),
    elevation(center, radius, controller.signal),
  ]);
  if (!worldRes.ok) throw Error(name + " inventory HTTP " + worldRes.status);
  const data = await worldRes.json();
  const quality = { rejected: 0, duplicates: 0 };
  const features = normalizeInventory(data.features, quality);
  const { grid, roads, parkingAreas, colliders } = geometry(
    center,
    radius,
    features,
    dem.at,
  );
  const ground = (x, z) => surfaceAt(grid, x, z);
  const objects = sceneObjects(
    features,
    center,
    radius,
    ground,
    data.sourceDates,
  );
  const net = new TrafficNetwork(
    roads,
    objects,
    parkingAreas,
    colliders,
    ground,
  );
  const physics = new Physics(colliders);
  net.setPopulation(
    {
      ...defaultPopulation,
      radius,
      vehicles: 2,
      pedestrians: 2,
      parking: 2,
      maxVehicles: 96,
      maxPeople: 80,
    },
    17,
  );
  const tracks = new Set(),
    overlaps = new Set(),
    samples = { moving: 0, people: 0, parked: 0 },
    hits = { moving: 0, people: 0, parked: 0 },
    examples = [];
  let badPose = 0,
    centerHits = 0;
  // Test the full length of the capsule used for mobility contacts; the maximum
  // spacing between probe centers is 0.5 m, including both hemispherical ends.
  function measure() {
    for (const a of net.actors) {
      const group = a.stall ? "parked" : a.edge.drive ? "moving" : "people";
      samples[group]++;
      tracks.add(a.id);
      const floor = ground(a.x, a.z) + a.edge.deck;
      if (
        !Number.isFinite(floor + a.x + a.z + a.yaw) ||
        Math.abs(a.x) > radius + 6 ||
        Math.abs(a.z) > radius + 6
      ) {
        badPose++;
        continue;
      }
      const [length, width, height] = a.model
        ? fleet[a.model]
        : [0.6, 0.6, 1.83];
      const r = width / 2,
        d = (length - width) / 2;
      let hit = false;
      if (physics.blocked(a.x, a.z, floor + 0.12, floor + 0.12 + height, 0.01))
        centerHits++;
      const parts = Math.max(1, Math.ceil((2 * d) / 0.5));
      for (let i = 0; i <= parts; i++) {
        const t = -d + (2 * d * i) / parts,
          x = a.x + t * Math.sin(a.yaw),
          z = a.z - t * Math.cos(a.yaw);
        if (physics.blocked(x, z, floor + 0.12, floor + 0.12 + height, r)) {
          hit = true;
          break;
        }
      }
      if (hit) {
        hits[group]++;
        if (!overlaps.has(a.id) && examples.length < 5)
          examples.push({
            id: a.id,
            group,
            road: a.edge.source,
            model: a.model,
            x: +a.x.toFixed(2),
            z: +a.z.toFixed(2),
          });
        overlaps.add(a.id);
      }
    }
  }
  // Compare the same parked ride plane used by the renderer with the four
  // approximate wheel supports on the rendered triangulated terrain.
  let parkedChecked = 0,
    maximumWheelResidual = 0,
    maximumGrade = 0;
  for (const a of net.actors.filter((a) => a.stall)) {
    const [length, width] = fleet[a.model],
      { height, pitch, roll } = rideSurface(a.x, a.z, a.yaw, ground),
      sin = Math.sin(a.yaw),
      cos = Math.cos(a.yaw);
    parkedChecked++;
    maximumGrade = Math.max(
      maximumGrade,
      100 * Math.hypot(Math.tan(pitch), Math.tan(roll)),
    );
    for (const along of [-length * 0.29, length * 0.29])
      for (const side of [-width * 0.37, width * 0.37]) {
        const road = ground(
          a.x + along * sin + side * cos,
          a.z - along * cos + side * sin,
        );
        const plane = height + along * Math.sin(pitch) + side * Math.sin(roll);
        maximumWheelResidual = Math.max(
          maximumWheelResidual,
          Math.abs(plane - road),
        );
      }
  }
  const initial = net.summary;
  measure();
  for (let i = 0; i < 360; i++) {
    net.step(0.25);
    measure();
  }
  return {
    name,
    center,
    source: data.source,
    truncated: data.truncated,
    terrainOriginMetres: dem.origin,
    featureCount: features.length,
    roads: roads.length,
    buildings: colliders.length,
    parkingAreas: parkingAreas.length,
    parkingTerrain: {
      parkedChecked,
      maximumGradePercent: +maximumGrade.toFixed(2),
      maximumWheelResidualM: +maximumWheelResidual.toFixed(3),
    },
    initial: {
      moving: initial.moving,
      people: initial.people,
      parked: initial.parked,
    },
    tracks: tracks.size,
    samples,
    bodyOverlapSamples: hits,
    centerOverlapSamples: centerHits,
    overlapTracks: overlaps.size,
    invalidPoseSamples: badPose,
    examples,
  };
}
(async () => {
  const results = [];
  for (const [name, center] of Object.entries(sites)) {
    const row = await check(name, center);
    results.push(row);
    console.error(
      name,
      JSON.stringify(row.bodyOverlapSamples),
      "tracks",
      row.tracks,
      "DEM",
      row.terrainOriginMetres,
    );
  }
  const report = {
    sceneRadiusM: 250,
    scenarioHour: 17,
    simulatedSeconds: 90,
    sampleIntervalSeconds: 0.25,
    areas: results,
  };
  const json = JSON.stringify(report, null, 2) + "\n";
  if (output) fs.writeFileSync(output, json);
  else process.stdout.write(json);
  if (
    results.some(
      (r) =>
        r.invalidPoseSamples ||
        r.overlapTracks ||
        r.terrainOriginMetres === null,
    )
  )
    process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
