// Rebuild the locally served mobility assets from pinned CC0 sources.
import fs from "node:fs/promises";
import { addBoxBody } from "./bake-box-body.mjs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Matrix3, Matrix4, Vector3, Color } from "three";

const require = createRequire(import.meta.url);
const offline = createRequire(
  path.join(
    path.resolve(process.env.MOBILITY_BAKE_TOOLS ?? "."),
    "package.json",
  ),
);
const { NodeIO, Document } = offline("@gltf-transform/core");
const { ALL_EXTENSIONS } = offline("@gltf-transform/extensions");
const { prune, weld, quantize, simplify } = offline("@gltf-transform/functions");
const { MeshoptDecoder, MeshoptSimplifier } = await import(
  pathToFileURL(offline.resolve("meshoptimizer"))
);
const sharp = offline("sharp");
const target = fileURLToPath(
  new URL("../public/realworld/mobility/", import.meta.url),
);
const inputs = JSON.parse(
  await fs.readFile(path.join(target, "sources.json"), "utf8"),
);
const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "sherpai-mobility-"));
const output = path.join(workspace, "assets");
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });

async function decode(kind, bytes, basis) {
  const dir = path.join(output, kind);
  await fs.mkdir(dir, { recursive: true });
  const doc = await io.readBinary(bytes);
  for (const [i, tex] of doc.getRoot().listTextures().entries()) {
    const k = new basis.KTX2File(tex.getImage());
    try {
      if (!k.startTranscoding()) throw Error("Invalid texture " + kind);
      const width = k.getWidth(),
        height = k.getHeight(),
        bytes = new Uint8Array(k.getImageTranscodedSizeInBytes(0, 0, 0, 13));
      if (!k.transcodeImage(bytes, 0, 0, 0, 13, 0, -1, -1))
        throw Error("Cannot decode " + kind);
      const image = sharp(bytes, {
        raw: { width, height, channels: 4 },
      }).resize({ width: 512, withoutEnlargement: true });
      const hasAlpha =
        k.getHasAlpha() && bytes.some((c, i) => i % 4 === 3 && c !== 255);
      const mime = hasAlpha ? "png" : "jpeg";
      const uri = "map-" + i + "." + (hasAlpha ? "png" : "jpg");
      tex
        .setImage(
          await (
            hasAlpha
              ? image.png()
              : image.jpeg({ quality: 87, chromaSubsampling: "4:4:4" })
          ).toBuffer(),
        )
        .setMimeType("image/" + mime)
        .setURI(uri);
    } finally {
      k.close();
      k.delete();
    }
  }
  for (const ext of doc.getRoot().listExtensionsUsed())
    if (
      ["EXT_meshopt_compression", "KHR_texture_basisu"].includes(
        ext.extensionName,
      )
    )
      ext.dispose();
  await io.write(path.join(dir, "model.gltf"), doc);
  console.log(kind);
}

async function packVehicle(kind, maxTriangles) {
  const dir = path.join(output, kind),
    file = path.join(dir, "model.gltf");
  const doc = await io.read(file),
    root = doc.getRoot(),
    scene = root.listScenes()[0],
    buf = root.listBuffers()[0];
  const nodes = root.listNodes().slice(),
    materials = root.listMaterials().slice();
  const source = (p) => p.getMaterial(),
    name = (m) => m.getName();
  const cols = materials.length,
    albedo = Buffer.alloc(cols * 8 * 8 * 3),
    mr = Buffer.alloc(albedo.length);
  function writeCell(buf, index, rgb) {
    for (let x = 0; x < 8; x++)
      for (let y = 0; y < 8; y++)
        for (let k = 0; k < 3; k++)
          buf[(y * cols * 8 + index * 8 + x) * 3 + k] = Math.round(
            255 * rgb[k],
          );
  }
  materials.forEach((mat, i) => {
    const color = new Color(...mat.getBaseColorFactor().slice(0, 3));
    if (/glass|screen/.test(name(mat)) && !name(mat).includes("mirror"))
      color.setRGB(0.085, 0.13, 0.15);
    color.convertLinearToSRGB();
    writeCell(albedo, i, color.toArray());
    writeCell(mr, i, [1, mat.getRoughnessFactor(), mat.getMetallicFactor()]);
  });
  const t = async (n, b) =>
    doc
      .createTexture(n)
      .setImage(
        await sharp(b, { raw: { width: cols * 8, height: 8, channels: 3 } })
          .png()
          .toBuffer(),
      )
      .setMimeType("image/png")
      .setURI(n + ".png");
  const pal = doc
    .createMaterial("authored surfaces")
    .setBaseColorTexture(await t("finish", albedo))
    .setMetallicRoughnessTexture(await t("reflectance", mr));
  for (const slot of [
    pal.getBaseColorTextureInfo(),
    pal.getMetallicRoughnessTextureInfo(),
  ])
    slot.setMinFilter(9729);
  const buckets = new Map(),
    pivots = new Map([["body", [0, 0, 0]]]);
  for (const node of nodes) {
    if (!node.getMesh()) continue;
    if (kind === "box-truck" && /^(boom|underlift|hook)/.test(node.getName()))
      continue;
    let par = node;
    while (
      par &&
      !/^(trailer_)?wheel_(?:[FMR]|[0-9]+)[LR]?$/.test(par.getName())
    )
      par = par.getParentNode();
    let trailer = kind === "semi" ? node : null;
    while (trailer && trailer.getName() !== "trailer")
      trailer = trailer.getParentNode();
    const wheel = par?.getName() ?? (trailer ? "trailer_body" : "body"),
      pivot = (par ?? trailer)?.getWorldTranslation() ?? [0, 0, 0];
    pivots.set(wheel, pivot);
    const mat4 = new Matrix4().fromArray(node.getWorldMatrix()),
      normal = new Matrix3().getNormalMatrix(mat4);
    for (const p of node.getMesh().listPrimitives()) {
      const m = source(p),
        mn = name(m),
        lamp = /^light_front$|^headlamp/.test(mn)
          ? "head"
          : /^light_rear$|^lamp_red$|^red$/.test(mn)
            ? "tail"
            : null;
      const explicit = m.getBaseColorTexture() || mn === "paint" || lamp;
      const material = explicit ? m : pal;
      const key = wheel + "|" + material.getName();
      if (!buckets.has(key))
        buckets.set(key, {
          wheel,
          material,
          pos: [],
          nor: [],
          uv: [],
          ids: [],
        });
      const g = buckets.get(key),
        base = g.pos.length / 3;
      const xyz = p.getAttribute("POSITION"),
        norm = p.getAttribute("NORMAL"),
        uv = p.getAttribute("TEXCOORD_0");
      const vec = new Vector3();
      for (let i = 0; i < xyz.getCount(); i++) {
        vec.fromArray(xyz.getElement(i, [])).applyMatrix4(mat4);
        g.pos.push(vec.x - pivot[0], vec.y - pivot[1], vec.z - pivot[2]);
        if (norm)
          vec
            .fromArray(norm.getElement(i, []))
            .applyMatrix3(normal)
            .normalize();
        else vec.set(0, 1, 0);
        g.nor.push(...vec.toArray());
        g.uv.push(
          ...(explicit
            ? (uv?.getElement(i, []) ?? [0, 0])
            : [(materials.indexOf(m) + 0.5) / cols, 0.5]),
        );
      }
      const ids =
        p.getIndices()?.getArray() ??
        Array.from({ length: xyz.getCount() }, (_, i) => i);
      for (let i = 0; i < ids.length; i += 3) {
        const flip = mat4.determinant() < 0;
        g.ids.push(
          base + ids[i],
          base + ids[i + (flip ? 2 : 1)],
          base + ids[i + (flip ? 1 : 2)],
        );
      }
    }
  }
  for (const node of nodes) node.dispose();
  const access = (arr, type, indices = false) =>
    doc
      .createAccessor()
      .setType(type)
      .setArray(indices ? new Uint16Array(arr) : new Float32Array(arr))
      .setBuffer(buf);
  for (const [wheel, pivot] of pivots) {
    const mesh = doc.createMesh(wheel);
    for (const g of buckets.values())
      if (g.wheel === wheel) {
        const prim = doc
          .createPrimitive()
          .setMaterial(g.material)
          .setAttribute("POSITION", access(g.pos, "VEC3"))
          .setAttribute("NORMAL", access(g.nor, "VEC3"))
          .setAttribute("TEXCOORD_0", access(g.uv, "VEC2"))
          .setIndices(access(g.ids, "SCALAR", true));
        mesh.addPrimitive(prim);
      }
    if (mesh.listPrimitives().length)
      scene.addChild(doc.createNode(wheel).setTranslation(pivot).setMesh(mesh));
  }
  if (kind === "box-truck") addBoxBody(doc, scene, buf);
  // Quantizing individual wheels in node space would replace their engineering pivots.
  await doc.transform(weld(), prune());
  if (maxTriangles) {
    // The opaque window finish avoids a second scene render for transmissive glass.
    root
      .listExtensionsUsed()
      .find((ext) => ext.extensionName === "KHR_materials_transmission")
      ?.dispose();
    const count = () =>
      root.listMeshes().reduce(
        (sum, mesh) =>
          sum +
          mesh.listPrimitives().reduce(
            (tris, primitive) => tris + primitive.getIndices().getCount() / 3,
            0,
          ),
        0,
      );
    if (count() > maxTriangles)
      await doc.transform(
        simplify({
          simplifier: MeshoptSimplifier,
          ratio: 0.8 * maxTriangles / count(),
          error: 0.03,
        }),
        prune(),
      );
    const triangles = count();
    if (triangles > maxTriangles)
      throw Error(`${kind} exceeds its triangle budget (${triangles})`);
  }
  await io.write(file, doc);
  const j = JSON.parse(await fs.readFile(file));
  // The box derivative retains the tow truck's exact checked UV maps and finish palettes.
  // A shared URI avoids downloading a second copy when either vehicle is already cached.
  if (kind === "box-truck") {
    for (const image of j.images) image.uri = "../truck/" + image.uri;
    await fs.writeFile(file, JSON.stringify(j, null, 2) + "\n");
  }
  const keep = new Set([
    "model.gltf",
    ...j.buffers.map((i) => i.uri),
    ...j.images.map((i) => i.uri),
  ]);
  for (const f of await fs.readdir(dir))
    if (!keep.has(f)) await fs.unlink(path.join(dir, f));
  console.log(
    kind,
    j.meshes.reduce((s, m) => s + m.primitives.length, 0),
    j.nodes.length,
  );
}

async function distanceFleet(vehicles, dir) {
  const out = new Document(),
    buf = out.createBuffer(),
    scene = out.createScene("Fleet");
  const mat = out
    .createMaterial("Distant finish")
    .setMetallicFactor(0.2)
    .setRoughnessFactor(0.54);
  for (const k of vehicles) {
    const doc = await io.read(path.join(dir, k, "model.gltf"));
    const root = doc.getRoot(),
      pos = [],
      norm = [],
      rgb = [],
      tint = [],
      indices = [],
      images = new Map();
    for (const t of root.listTextures()) {
      const image = await sharp(t.getImage())
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      images.set(t, image);
    }
    for (const n of root.listNodes())
      for (const p of n.getMesh()?.listPrimitives() ?? []) {
        const m = p.getMaterial();
        const mf = m.getBaseColorFactor(),
          tex = images.get(m.getBaseColorTexture()),
          tx = p.getAttribute("TEXCOORD_0");
        const xyz = p.getAttribute("POSITION"),
          nor = p.getAttribute("NORMAL"),
          wm = new Matrix4().fromArray(n.getWorldMatrix()),
          nm = new Matrix3().getNormalMatrix(wm),
          base = pos.length / 3;
        const painted = m.getName() === "paint" && k !== "taxi",
          c = new Color(),
          v = new Vector3();
        for (let i = 0; i < xyz.getCount(); i++) {
          pos.push(
            ...v.fromArray(xyz.getElement(i, [])).applyMatrix4(wm).toArray(),
          );
          norm.push(
            ...v
              .fromArray(nor.getElement(i, []))
              .applyMatrix3(nm)
              .normalize()
              .toArray(),
          );
          c.setRGB(
            painted ? 1 : mf[0],
            painted ? 1 : mf[1],
            painted ? 1 : mf[2],
          );
          if (tex && tx) {
            const uv = tx.getElement(i, []),
              { width, height, channels } = tex.info,
              idx =
                (Math.min(
                  height - 1,
                  Math.floor((uv[1] - Math.floor(uv[1])) * height),
                ) *
                  width +
                  Math.min(
                    width - 1,
                    Math.floor((uv[0] - Math.floor(uv[0])) * width),
                  )) *
                channels;
            c.multiply(
              new Color()
                .setRGB(
                  tex.data[idx] / 255,
                  tex.data[idx + 1] / 255,
                  tex.data[idx + 2] / 255,
                )
                .convertSRGBToLinear(),
            );
          }
          rgb.push(
            ...c
              .toArray()
              .map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)),
          );
          tint.push(painted ? 1 : 0);
        }
        indices.push(...Array.from(p.getIndices().getArray(), (i) => i + base));
      }
    const xyz = new Float32Array(pos),
      ids = new Uint32Array(indices);
    const [simplified] = MeshoptSimplifier.simplifySloppy(
      ids,
      xyz,
      3,
      null,
      Math.min(ids.length, 640 * 3),
      0.09,
    );
    const used = new Map(),
      remap = [];
    for (const id of simplified) {
      if (!used.has(id)) used.set(id, used.size);
      remap.push(used.get(id));
    }
    const select = (arr, components) =>
      [...used.keys()].flatMap((i) =>
        arr.slice(i * components, (i + 1) * components),
      );
    const a = (arr, type) =>
      out.createAccessor().setType(type).setArray(arr).setBuffer(buf);
    const p = out
      .createPrimitive()
      .setMaterial(mat)
      .setIndices(a(new Uint16Array(remap), "SCALAR"))
      .setAttribute("POSITION", a(new Float32Array(select(pos, 3)), "VEC3"))
      .setAttribute("NORMAL", a(new Float32Array(select(norm, 3)), "VEC3"))
      .setAttribute(
        "COLOR_0",
        a(new Uint8Array(select(rgb, 3)), "VEC3").setNormalized(true),
      )
      .setAttribute("_PAINT", a(new Float32Array(select(tint, 1)), "SCALAR"));
    scene.addChild(
      out.createNode(k).setMesh(out.createMesh(k).addPrimitive(p)),
    );
    console.log(k, simplified.length / 3);
  }
  await out.transform(
    weld(),
    quantize({ pattern: /^(POSITION|NORMAL|COLOR_0)$/ }),
    prune(),
  );
  await io.write(path.join(dir, "distance.gltf"), out);
}

try {
  const basisDir = path.dirname(
    require.resolve("three/examples/jsm/libs/basis/basis_transcoder.js"),
  );
  const moduleFile = path.join(workspace, "basis.cjs");
  await fs.copyFile(path.join(basisDir, "basis_transcoder.js"), moduleFile);
  const basis = await require(moduleFile)({
    wasmBinary: await fs.readFile(path.join(basisDir, "basis_transcoder.wasm")),
  });
  basis.initializeBasis();
  await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
  const vehicles = [];
  for (const [kind, source] of Object.entries(inputs).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (process.argv[2] && kind !== process.argv[2]) continue;
    const response = await fetch(source.url);
    if (!response.ok) throw Error(`HTTP ${response.status}: ${source.url}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (createHash("sha256").update(bytes).digest("hex") !== source.sha256)
      throw Error("Source digest mismatch for " + kind);
    await decode(kind, bytes, basis);
    if (!source.rigged) {
      if (!source.playerOnly) vehicles.push(kind);
      await packVehicle(kind, source.maxTriangles);
    }
  }
  if (!process.argv[2]) await distanceFleet(vehicles, output);
  await fs.cp(output, target, { recursive: true });
} finally {
  await fs.rm(workspace, { recursive: true, force: true });
}
