import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, openAsBlob, readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const revision =
  process.argv[2] === undefined
    ? null
    : execFileSync(
        "git",
        [
          "rev-parse",
          "--verify",
          "--end-of-options",
          process.argv[2] + "^{commit}",
        ],
        { cwd: root, encoding: "utf8" },
      ).trim();
const archive = join(
  root,
  "apps/web/map-data/ann-arbor-reality-plus-2km.scene.gz",
);
registerHooks({
  resolve(id, context, next) {
    if (id.startsWith("bench:")) return { url: id, shortCircuit: true };
    if (!context.parentURL?.startsWith("bench:")) return next(id, context);
    if (!id.startsWith("."))
      return next(id, {
        ...context,
        parentURL: pathToFileURL(join(root, "package.json")).href,
      });
    const url = new URL(id, context.parentURL);
    if (!url.pathname.endsWith(".ts")) url.pathname += ".ts";
    return { url: url.href, shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.startsWith("bench:")) return next(url, context);
    const path = "apps/web/src" + new URL(url).pathname;
    const source = revision
      ? execFileSync("git", ["show", revision + ":" + path], {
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

const { decodeDetail } =
  await import("bench://offline/features/realworld/detail-scene.ts");
const file = await openAsBlob(archive);
const start = performance.now();
const world = await decodeDetail(file);
const decodeMs = performance.now() - start;
const { maxRSS } = process.resourceUsage();

const archiveHash = createHash("sha256");
for await (const bytes of createReadStream(archive)) archiveHash.update(bytes);
const arrays = createHash("sha256");
let typedArrayBytes = 0;
function hashArrays(value) {
  if (ArrayBuffer.isView(value)) {
    arrays.update(
      new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
    );
    typedArrayBytes += value.byteLength;
  } else if (value instanceof Map || value instanceof Set) {
    for (const item of value.values()) hashArrays(item);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) hashArrays(item);
  }
}
hashArrays(world);
const metadata = JSON.stringify(world, (_key, value) => {
  if (ArrayBuffer.isView(value))
    return { type: value.constructor.name, bytes: value.byteLength };
  if (value instanceof Map) return { type: "map", entries: [...value] };
  if (value instanceof Set) return { type: "set", entries: [...value] };
  return value;
});
console.log(
  JSON.stringify(
    {
      revision: revision ?? "working-tree",
      environment: {
        node: process.version,
        arch: arch(),
        os: platform(),
        release: release(),
        cpu: cpus()[0]?.model,
        ramGiB: totalmem() / 1024 ** 3,
      },
      archiveBytes: file.size,
      archiveSha256: archiveHash.digest("hex"),
      decodeMs: Number(decodeMs.toFixed(1)),
      peakProcessRssMiB: Number((maxRSS / 1024).toFixed(1)),
      typedArrayBytes,
      typedArraysSha256: arrays.digest("hex"),
      sceneMetadataSha256: createHash("sha256").update(metadata).digest("hex"),
      center: world.center,
      radius: world.radius,
      meshes: world.meshes.length,
      roads: world.roads.length,
      objects: world.objects.length,
      trafficJunctions: world.trafficLayout.junctions.size,
      terrainOriginElevation: world.originElevation,
    },
    null,
    2,
  ),
);
