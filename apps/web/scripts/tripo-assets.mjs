// Build a SherpAI GLB from a reviewed provider export. This tool is offline.
import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile, stat, mkdir, rename } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const directory = fileURLToPath(
  new URL("../public/realworld/tripo/", import.meta.url),
);
const recipes = JSON.parse(
  await readFile(resolve(directory, "recipes.json"), "utf8"),
);
const {
  positionals: [command, slot, input],
  values: { source, feature, out = directory, provider = "tripo" },
} = parseArgs({
  allowPositionals: true,
  options: {
    source: { type: "string" },
    feature: { type: "string" },
    out: { type: "string" },
    provider: { type: "string" },
  },
});

if (command === "plan") {
  if (provider === "tripo")
    console.log(
      `Studio plan: ${Object.keys(recipes.assets).length * recipes.estimated_credits_per_export} estimated credits of ${recipes.studio_plan_credits}, one standard export per slot. Confirm each task's price and available free credits before generating.`,
    );
  else console.log("Reviewed GLB slots. Importing makes no provider calls.");
  for (const [id, spec] of Object.entries(recipes.assets))
    console.log(`\n${id}\n${spec.prompt}`);
} else {
  await importAsset();
}

async function importAsset() {
  const providers = {
    tripo: ["tripo3d.ai", "www.tripo3d.ai", "studio.tripo3d.ai"],
    higgsfield: ["higgsfield.ai", "www.higgsfield.ai"],
  };
  if (
    command !== "import" ||
    !Object.hasOwn(providers, provider) ||
    !Object.hasOwn(recipes.assets, slot) ||
    !input ||
    !source
  ) {
    throw Error(
      "Usage: tripo-assets.mjs import <slot> <file.glb> --source <provider project URL> [--provider tripo|higgsfield] [--feature <mapped ID>]",
    );
  }
  const provenance = new URL(source);
  if (
    provenance.protocol !== "https:" ||
    !providers[provider].includes(provenance.hostname) ||
    provenance.username ||
    provenance.password ||
    provenance.search ||
    provenance.hash ||
    provenance.pathname === "/"
  ) {
    throw Error(
      `Use a ${provider} project or model page URL without tokens or query parameters`,
    );
  }
  if (slot === "building" ? !feature?.trim() : feature !== undefined)
    throw Error(
      "--feature is required for the building slot and applies only to it",
    );
  const { size } = await stat(input);
  if (size < 20 || size > 40_000_000)
    throw Error("Expected a GLB smaller than 40 MB");
  const bytes = await readFile(input);
  checkContainer(bytes);

  const tools = createRequire(
    resolve(process.env.TRIPO_ASSET_TOOLS ?? ".", "package.json"),
  );
  const { NodeIO, getBounds } = tools("@gltf-transform/core");
  const { ALL_EXTENSIONS } = tools("@gltf-transform/extensions");
  const {
    dedup,
    flatten,
    join,
    prune,
    simplify,
    textureCompress,
    weld,
    getGLPrimitiveCount,
  } = tools("@gltf-transform/functions");
  const sharp = tools("sharp");
  const { MeshoptDecoder, MeshoptSimplifier } = tools("meshoptimizer");
  await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const doc = await io.readBinary(bytes);
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene || root.listScenes().length !== 1)
    throw Error("Use a GLB with one scene");
  const bounds = getBounds(scene);
  const dimensions = bounds.max.map((n, axis) => n - bounds.min[axis]);
  if (!dimensions.every((n) => Number.isFinite(n) && n > 0.0001))
    throw Error(
      "The model must have finite, nonzero dimensions along all three axes",
    );

  const actor = slot === "sedan" || slot === "pedestrian";
  if (slot === "sedan") {
    const wheels = scene
      .listChildren()
      .filter((node) => /^wheel_[FR][LR]$/.test(node.getName()));
    if (
      new Set(wheels.map((node) => node.getName())).size !== 4 ||
      root.listSkins().length ||
      dimensions[2] / dimensions[0] < 1.6 ||
      dimensions[2] / dimensions[0] > 3.2 ||
      dimensions[1] / dimensions[0] < 0.55 ||
      dimensions[1] / dimensions[0] > 1.05
    ) {
      throw Error(
        "Sedan requires four direct wheel_[FR][LR] nodes, +Z forward and sedan proportions",
      );
    }
  } else if (slot === "pedestrian") {
    const clips = new Set(
      root
        .listAnimations()
        .filter((clip) => clip.listChannels().length)
        .map((clip) => clip.getName()),
    );
    if (!root.listSkins().length || !clips.has("idle") || !clips.has("walk"))
      throw Error(
        "Pedestrian requires a skinned mesh and reviewed in-place idle and walk clips",
      );
  } else if (root.listSkins().length || root.listAnimations().length) {
    throw Error("Buildings and roadside assets must be static");
  }

  const measure = () => {
    let triangles = 0,
      primitives = 0;
    scene.traverse((node) => {
      for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
        if (primitive.getMode() !== 4) throw Error("Use triangle primitives");
        triangles += getGLPrimitiveCount(primitive);
        primitives++;
      }
    });
    return { triangles, primitives };
  };
  const spec = recipes.assets[slot];
  await doc.transform(dedup(), prune());
  if (!actor) await doc.transform(flatten(), join(), prune());
  const initial = measure();
  if (initial.triangles > spec.max_triangles) {
    await doc.transform(
      weld(),
      simplify({
        simplifier: MeshoptSimplifier,
        ratio: Math.max(0.01, (spec.max_triangles / initial.triangles) * 0.88),
        error: 0.015,
      }),
      prune(),
    );
  }
  const budget = measure();
  if (
    !budget.triangles ||
    budget.triangles > spec.max_triangles ||
    budget.primitives > spec.max_primitives
  ) {
    throw Error(
      `Asset exceeds geometry budget (${budget.triangles} triangles, ${budget.primitives} primitives)`,
    );
  }
  const resolution = slot === "building" || actor ? 512 : 256;
  const textures = root.listTextures();
  if (textures.length > (actor ? 8 : 4))
    throw Error(
      "Texture count exceeds the slot budget. Bake a shared material atlas.",
    );
  for (const texture of textures) {
    const size = texture.getSize();
    if (!size || size.some((dimension) => dimension > 4096))
      throw Error("Use PNG, JPEG, or WebP textures up to 4096 pixels per side");
  }
  await doc.transform(
    textureCompress({
      encoder: sharp,
      targetFormat: "webp",
      resize: [resolution, resolution],
      quality: 80,
    }),
  );
  for (const ext of root.listExtensionsUsed()) {
    if (ext.extensionName === "EXT_meshopt_compression") ext.dispose();
  }
  const glb = await io.writeBinary(doc);
  if (glb.byteLength > spec.max_bytes)
    throw Error(`GLB exceeds the ${spec.max_bytes} byte slot budget`);
  checkContainer(Buffer.from(glb), true);
  const sha256 = createHash("sha256").update(glb).digest("hex");
  const file = `${slot}-${sha256.slice(0, 20)}.glb`;
  await mkdir(out, { recursive: true });
  const catalogPath = resolve(out, "catalog.json");
  const catalog = JSON.parse(
    await readFile(catalogPath, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return '{"schema_version":1,"assets":{}}';
    }),
  );
  if (
    catalog.schema_version !== 1 ||
    !catalog.assets ||
    Array.isArray(catalog.assets)
  )
    throw Error("Unsupported Tripo catalog");
  catalog.assets[slot] = {
    file,
    sha256,
    bytes: glb.byteLength,
    ...budget,
    source: provenance.href,
    source_provider: provider,
    ...(feature ? { feature_id: feature.trim() } : {}),
  };
  await writeFile(resolve(out, file), glb);
  const next = catalogPath + "." + randomUUID() + ".tmp";
  await writeFile(next, JSON.stringify(catalog, null, 2) + "\n");
  await rename(next, catalogPath);
  console.log(
    `${file} · ${budget.triangles} triangles · ${budget.primitives} primitives · ${glb.byteLength} bytes`,
  );
}

function checkContainer(glb, output = false) {
  if (
    glb.length < 20 ||
    glb.toString("ascii", 0, 4) !== "glTF" ||
    glb.readUInt32LE(4) !== 2 ||
    glb.readUInt32LE(8) !== glb.length ||
    glb.toString("ascii", 16, 20) !== "JSON" ||
    glb.readUInt32LE(12) > glb.length - 20
  )
    throw Error("Expected a self-contained glTF 2 GLB with a valid header");
  const json = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
  if (
    [...(json.images ?? []), ...(json.buffers ?? [])].some((value) => value.uri)
  )
    throw Error("GLB must embed all textures and geometry");
  const allowed = output
    ? ["EXT_texture_webp", "KHR_mesh_quantization", "KHR_texture_transform"]
    : [
        "EXT_texture_webp",
        "KHR_mesh_quantization",
        "KHR_texture_transform",
        "EXT_meshopt_compression",
        "KHR_materials_specular",
        "KHR_materials_ior",
        "KHR_materials_unlit",
      ];
  if ((json.extensionsRequired ?? []).some((name) => !allowed.includes(name)))
    throw Error("Unsupported required GLB extension. Export a standard GLB.");
}
