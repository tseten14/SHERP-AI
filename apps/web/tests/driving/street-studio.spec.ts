import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { Box3, BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { prepareRenderMesh } from "../../src/features/realworld/mesh-upload";
import { addStreetFixture, planStreetBatches } from "../../src/features/realworld/street-batches";
import catalog from "../../public/realworld/studio/manifest.json";
import finishes from "../../public/realworld/higgsfield/manifest.json";
import {
  campus,
  frame,
  type WorldFeature,
} from "../../src/features/realworld/geo";
import { geometry } from "../../src/features/realworld/geometry";
import { TripoStreet } from "../../src/features/realworld/tripo-street";

const root = resolve(__dirname, "../../public/realworld/studio");
const higgsfield = resolve(root, "../higgsfield");

function webpSize(file: Buffer) {
  switch (file.toString("ascii", 12, 16)) {
    case "VP8 ":
      return [file.readUInt16LE(26) & 0x3fff, file.readUInt16LE(28) & 0x3fff];
    case "VP8L": {
      const packed = file.readUInt32LE(21);
      return [(packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1];
    }
    case "VP8X":
      return [file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1];
    default:
      throw Error("Unknown WebP encoding.");
  }
}

test("multi-draw street fixtures hide independently during model swaps", () => {
  const left = prepareRenderMesh({
    kind: "furniture", detailKey: "bench-a",
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 1, 1, 0),
    colors: new Float32Array(9),
    depth: new Float32Array(),
    uvs: new Float32Array(),
  });
  const right = { ...left, detailKey: "bench-b" };
  const transit = { ...left, kind: "transit" as const };
  const indexed = { ...left, indices: Uint16Array.of(0, 1, 2) };
  const plans = planStreetBatches([left, right, transit, indexed]);
  const plan = plans.get(left)!;
  expect(plans.get(right)).toBe(plan);
  expect(plans.get(transit)).not.toBe(plan);
  expect(plans.get(indexed)).not.toBe(plan);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(left.positions, 3));
  const material = new MeshBasicMaterial();
  const first = addStreetFixture(plan, geometry, material);
  const second = addStreetFixture(plan, geometry, material);
  expect(second.batch).toBe(first.batch);
  first.visible = false;
  expect(first.batch.getVisibleAt(0)).toBe(false);
  expect(first.batch.getVisibleAt(1)).toBe(true);
  first.visible = true;
  expect(first.batch.getVisibleAt(0)).toBe(true);
  first.batch.dispose();
  geometry.dispose();
  material.dispose();
});

test("Blender street assets keep their declared bounds, budgets and embedded data", async () => {
  expect(Object.keys(catalog.assets)).toHaveLength(6);
  for (const [name, entry] of Object.entries(catalog.assets)) {
    const bytes = await readFile(resolve(root, entry.file));
    expect(entry.file).toBe(`${name}-${entry.sha256.slice(0, 20)}.glb`);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(entry.sha256);
    expect(bytes.length).toBe(entry.bytes);
    expect(bytes.readUInt32LE(0)).toBe(0x46546c67);
    expect(bytes.readUInt32LE(4)).toBe(2);
    expect(bytes.readUInt32LE(8)).toBe(bytes.length);

    const doc = JSON.parse(
      bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
    );
    const triangles = doc.meshes.flatMap(
      (mesh: { primitives: unknown[] }) => mesh.primitives,
    );
    expect(triangles).toHaveLength(entry.primitives);
    expect(entry.primitives).toBeLessThanOrEqual(2);
    expect(entry.triangles).toBeLessThanOrEqual(800);
    let count = 0;
    for (const primitive of triangles) {
      expect(primitive).toMatchObject({
        attributes: {
          POSITION: expect.any(Number),
          NORMAL: expect.any(Number),
        },
      });
      expect(
        doc.accessors[primitive.attributes.POSITION].min[1],
      ).toBeGreaterThanOrEqual(-0.01);
      count += doc.accessors[primitive.indices].count / 3;
    }
    expect(count).toBe(entry.triangles);
    expect(
      doc.buffers.every((buffer: { uri?: string }) => buffer.uri === undefined),
    ).toBe(true);
    expect(doc.extensionsRequired ?? []).toEqual([]);
  }

  for (const [name, entry] of Object.entries(catalog.maps)) {
    const bytes = await readFile(resolve(root, entry.file));
    expect(entry.file).toBe(name + ".webp");
    expect(bytes.length).toBe(entry.bytes);
    expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(entry.sha256);
    expect(webpSize(bytes)).toEqual([entry.width, entry.height]);
  }
});

test("Higgsfield finishes preserve Blender bench geometry and use bounded embedded assets", async () => {
  for (const asset of Object.values(finishes.masonry)) {
    const bytes = await readFile(resolve(higgsfield, asset.file));
    expect(bytes.length).toBe(asset.bytes);
    expect(bytes.length).toBeLessThan(144 * 1024);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(asset.sha256);
    expect(webpSize(bytes)).toEqual([asset.size, asset.size]);
  }

  const bench = await readFile(resolve(higgsfield, finishes.bench.file));
  expect(bench.length).toBe(finishes.bench.bytes);
  expect(bench.length).toBeLessThan(96 * 1024);
  expect(createHash("sha256").update(bench).digest("hex")).toBe(
    finishes.bench.sha256,
  );
  const geometryData = (glb: Buffer) => {
    const jsonLength = glb.readUInt32LE(12);
    const data = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength));
    const primitives = data.meshes.flatMap(
      (mesh: { primitives: unknown[] }) => mesh.primitives,
    );
    const readAttribute = (index: number) => {
      const accessor = data.accessors[index];
      const view = data.bufferViews[accessor.bufferView];
      const width =
        accessor.type === "VEC3" ? 12 : accessor.componentType === 5125 ? 4 : 2;
      const stride = view.byteStride ?? width;
      const offset =
        28 + jsonLength + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      return Buffer.concat(
        Array.from({ length: accessor.count }, (_, i) =>
          glb.subarray(offset + i * stride, offset + i * stride + width),
        ),
      );
    };
    const meshBytes = primitives.map(
      (p: {
        attributes: { POSITION: number; NORMAL: number };
        indices: number;
      }) =>
        Buffer.concat([
          readAttribute(p.attributes.POSITION),
          readAttribute(p.attributes.NORMAL),
          readAttribute(p.indices),
        ]),
    );
    return { data, meshBytes };
  };
  const { data, meshBytes } = geometryData(bench);
  const original = geometryData(
    await readFile(resolve(root, catalog.assets.bench.file)),
  );
  expect(meshBytes).toEqual(original.meshBytes);
  expect(data.images).toEqual([
    expect.objectContaining({
      mimeType: "image/jpeg",
      bufferView: expect.any(Number),
    }),
  ]);
  expect(data.extensionsRequired ?? []).toEqual([]);
});

test("instanced Blender furniture keeps its ground anchor across LOD swaps", async () => {
  const entry = catalog.assets.bench;
  const bytes = await readFile(resolve(root, entry.file));
  const fetch = globalThis.fetch;
  globalThis.fetch = async (input, init) =>
    input === `/realworld/studio/${entry.file}`
      ? new Response(new Uint8Array(bytes))
      : fetch(input, init);
  const street = new TripoStreet();
  const parent = new Group();
  const fallback = new Mesh();
  const layers = {
    furniture: true,
    transit: true,
    traffic: true,
    barriers: true,
    parking: true,
  };
  const place = {
    slot: "bench" as const,
    layer: "furniture" as const,
    dimensions: entry.dimensions_m,
    x: 0,
    y: 12.3,
    z: 0,
    yaw: 1,
  };
  try {
    street.setWindow(parent, { cell: [place] });
    street.registerFallback("cell", fallback);
    expect(fallback.visible).toBe(true);
    await expect
      .poll(() => {
        street.update(0, 0, false, layers);
        return street.visibleInstances;
      })
      .toBe(1);
    expect(fallback.visible).toBe(false);
    const bounds = new Box3().setFromObject(parent);
    expect(bounds.min.y).toBeCloseTo(place.y, 4);
    expect(bounds.max.y - bounds.min.y).toBeCloseTo(entry.dimensions_m[1], 4);

    street.update(111, 0, false, layers);
    expect(street.visibleInstances).toBe(1);
    street.update(124, 0, false, layers);
    expect(street.visibleInstances).toBe(0);
    expect(fallback.visible).toBe(true);
    street.update(0, 0, false, layers);
    expect(street.visibleInstances).toBe(1);
  } finally {
    street.close();
    globalThis.fetch = fetch;
  }
  expect(parent.children).toHaveLength(0);
  expect(fallback.visible).toBe(true);
});

test("a mapped manhole sits against the sloped road surface", () => {
  const local = frame(campus);
  const features: WorldFeature[] = [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: local.toGeo(0, 3) },
      properties: { id: "cover", class: "utilities", subclass: "manhole" },
    },
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [local.toGeo(-30, 3), local.toGeo(30, 3)],
      },
      properties: {
        id: "road",
        class: "ground",
        subclass: "residential",
        drive: true,
      },
    },
  ];
  const { meshes, tripo } = geometry(
    campus,
    100,
    features,
    (x, z) => 0.1 * x + 0.04 * z,
  );
  const [cover] = Object.values(tripo)
    .flat()
    .filter((place) => place.slot === "manhole");
  expect(cover.x).toBeCloseTo(0, 4);
  expect(cover.z).toBeCloseTo(3, 4);
  expect(cover.y).toBeCloseTo(0.12 + 0.075 - 0.02, 4);
  expect(cover.up?.[0]).toBeCloseTo(-0.1, 4);
  expect(cover.up?.[2]).toBeCloseTo(-0.04, 4);
  const fallback = meshes.find((mesh) =>
    mesh.detailKey?.includes("/manhole/"),
  )!;
  for (let i = 0; i < fallback.positions.length; i += 3) {
    const [x, y, z] = fallback.positions.subarray(i, i + 3);
    const clearance = y - (0.1 * x + 0.04 * z + 0.075);
    expect(clearance).toBeGreaterThan(-0.004);
    expect(clearance).toBeLessThan(0.014);
  }
});

for (const benchMode of ["hybrid", "blender", "procedural"] as const) {
  test(`Driving Simulation renders ${benchMode} bench and available surface finishes`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 960, height: 640 });
    await page.addInitScript(() =>
      localStorage.setItem("sherpai.realworld.graphics", "Balanced"),
    );
    await page.route("**/api/realworld/world?*", (route) => {
      const [lon, lat] = new URL(route.request().url()).searchParams
        .get("center")!
        .split(",")
        .map(Number);
      const local = frame([lon, lat]);
      const features: WorldFeature[] = [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: local.toGeo(8, 0) },
          properties: {
            id: "fixture-bench",
            source: "fixture",
            class: "furniture",
            subclass: "bench",
          },
        },
        {
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: [local.toGeo(0, -25), local.toGeo(0, 25)],
          },
          properties: {
            id: "fixture-road",
            source: "fixture",
            class: "ground",
            subclass: "residential",
            drive: true,
          },
        },
        {
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                local.toGeo(7, 8),
                local.toGeo(18, 8),
                local.toGeo(18, 24),
                local.toGeo(7, 24),
                local.toGeo(7, 8),
              ],
            ],
          },
          properties: {
            id: "fixture-building",
            source: "fixture",
            class: "buildings",
            subclass: "apartments",
            height_m: 14,
          },
        },
      ];
      return route.fulfill({
        json: { source: "ann-arbor-archive", features, truncated: false },
      });
    });
    await page.route("**/realworld/elevation-v1/**", (route) => route.abort());
    await page.route("**/api/realworld/tiles/dem/**", (route) => route.abort());
    const missingGlb = benchMode === "procedural";
    const hybrid = "/realworld/higgsfield/" + finishes.bench.file;
    const original = "/realworld/studio/" + catalog.assets.bench.file;
    if (benchMode !== "hybrid")
      await page.route("**" + hybrid, (route) => route.abort());
    if (missingGlb) {
      await page.route("**" + original, (route) => route.abort());
      await page.route("**/realworld/studio/ground-detail.webp", (route) =>
        route.abort(),
      );
    }
    const load = missingGlb
      ? page.waitForEvent("requestfailed", {
          predicate: (request) => request.url().endsWith(original),
          timeout: 30000,
        })
      : page.waitForResponse(
          (response) =>
            response
              .url()
              .endsWith(benchMode === "hybrid" ? hybrid : original) &&
            response.ok(),
          { timeout: 30000 },
        );
    const textures: Promise<unknown>[] = Object.values(catalog.maps).map(
      (entry) => {
        const legacy = missingGlb && entry.file === "ground-detail.webp";
        const path =
          (legacy ? "/realworld/" : "/realworld/studio/") + entry.file;
        return page.waitForResponse(
          (response) => response.url().endsWith(path) && response.ok(),
          { timeout: 30000 },
        );
      },
    );
    for (const { file } of Object.values(finishes.masonry)) {
      const path = "/realworld/higgsfield/" + file;
      if (benchMode === "procedural") {
        await page.route("**" + path, (route) => route.abort());
        textures.push(
          page.waitForEvent("requestfailed", {
            predicate: (request) => request.url().endsWith(path),
            timeout: 30000,
          }),
        );
      } else {
        textures.push(
          page.waitForResponse(
            (response) => response.url().endsWith(path) && response.ok(),
            { timeout: 30000 },
          ),
        );
      }
    }
    const shaderErrors: string[] = [];
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        /WebGLProgram|shader/i.test(message.text())
      )
        shaderErrors.push(message.text());
    });
    await page.goto("/maps/realworld-simulation");
    const canvas = page.locator(".rw-world");
    await expect(canvas).toHaveAttribute("data-ready", "true", {
      timeout: 30000,
    });
    await Promise.all([load, ...textures]);
    await expect(page.getByLabel("Player vehicle")).toBeEnabled();
    if (missingGlb) {
      await expect(canvas).toHaveAttribute("data-tripo-static", "0");
    } else {
      await expect
        .poll(async () =>
          Number(await canvas.getAttribute("data-tripo-static")),
        )
        .toBeGreaterThan(0);
    }
    expect(shaderErrors).toEqual([]);
  });
}
