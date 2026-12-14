import { chooseSceneRadius } from "../fixtures/scene-radius";
import roofRecords from "../../src/features/realworld/landmark-survey.json";
import { Physics } from "../../src/features/realworld/physics";
import { area } from "../../src/features/realworld/roof";
import { measuredRoof } from "../../src/features/realworld/measured-roof";
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { campus, frame } from "../../src/features/realworld/geo";
import { geometry } from "../../src/features/realworld/geometry";
import { reconstructCanopy } from "../../src/features/realworld/canopy-survey";
import {
  captureCoverage,
  captureBounds,
  canopyBounds,
  captureWindow,
} from "../../src/features/realworld/capture-coverage";
import { archiveWorldFeatures } from "../../src/lib/map/archive-world";

test("registered capture windows preserve north and east across a floating-origin change", () => {
  expect(captureCoverage(campus, 100)).toBe("inside");
  expect(captureCoverage(campus, 2000)).toBe("partial");
  expect(captureCoverage([-122.42, 37.77], 250)).toBe("outside");
  for (const origin of [campus, frame(campus).toGeo(280, -111)]) {
    const box = captureWindow(origin, captureBounds);
    const projection = frame(origin);
    const nw = projection.toGeo(box.x, box.z);
    const se = projection.toGeo(box.x + box.width, box.z + box.depth);
    expect(nw[0]).toBeCloseTo(captureBounds[0], 8);
    expect(nw[1]).toBeCloseTo(captureBounds[3], 8);
    expect(se[0]).toBeCloseTo(captureBounds[2], 8);
    expect(se[1]).toBeCloseTo(captureBounds[1], 8);
  }
});

test("published campus survey matches mapped trees and excludes obstructed returns", () => {
  const directory = resolve("public/realworld/capture");
  const source = JSON.parse(
    readFileSync(resolve(directory, "manifest.json"), "utf8"),
  );
  for (const [name, hash] of Object.entries(source.assets)) {
    expect(
      createHash("sha256")
        .update(readFileSync(resolve(directory, name)))
        .digest("hex"),
    ).toBe(hash);
  }
  expect(source.bounds).toEqual(captureBounds);
  expect(source.canopyBounds).toEqual(canopyBounds);
  const bytes = Uint8Array.from(
    readFileSync(resolve(directory, "canopy.bin")),
  ).buffer;
  expect(bytes.byteLength).toBe(source.candidateCanopyReturns * 9);
  const archive = new DatabaseSync(resolve("map-data/ann-arbor.mbtiles"), {
    readOnly: true,
  });
  try {
    const rows = archiveWorldFeatures(
      archive,
      frame(campus).bounds(250),
      22000,
    );
    const world = geometry(campus, 250, rows.features, () => 0);
    const job = {
      window: captureWindow(campus, canopyBounds),
      trees: world.trees.map(([x, z, h]): [number, number, number, number] => [
        x,
        z,
        h,
        0,
      ]),
      buildings: world.colliders,
    };
    const start = performance.now();
    const survey = reconstructCanopy(bytes, job);
    console.info("250 m archived campus survey", {
      milliseconds: Math.round(performance.now() - start),
      mappedTrees: world.trees.length,
      matchedTrees: survey.anchors.length,
      returns: survey.positions.length / 3,
      gpuBytes: survey.positions.byteLength + survey.colors.byteLength,
    });
    expect(survey.anchors.length).toBeGreaterThan(10);
    expect(survey.positions.length / 3).toBeGreaterThan(800);
    expect(survey.positions.length).toBe(survey.colors.length);
    expect(survey.positions.every(Number.isFinite)).toBe(true);
    const blocked = reconstructCanopy(bytes, {
      ...job,
      buildings: [
        {
          rings: [
            [
              [-1000, -1000],
              [1000, -1000],
              [1000, 1000],
              [-1000, 1000],
            ],
          ],
          bottom: 0,
          top: 100,
        },
      ],
    });
    expect(blocked.anchors.length).toBe(0);
  } finally {
    archive.close();
  }
});

test("historic landmark roof relief tiles the matched footprint and supplies the drone contact surface", () => {
  const db = new DatabaseSync(resolve("map-data/ann-arbor.mbtiles"), {
    readOnly: true,
  });
  try {
    const projection = frame(campus);
    const features = archiveWorldFeatures(
      db,
      projection.bounds(2000),
      22000,
    ).features;
    const landmarks = features.filter(
      (f) => f.properties.id && Object.hasOwn(roofRecords, f.properties.id),
    );
    const roofs = geometry(campus, 2000, landmarks, () => 0).colliders.flatMap(
      (c) => (c.roofField ? [c.roofField] : []),
    );
    console.info(
      "Accepted archive roofs",
      roofs.map((r) => r.sourceId),
    );
    expect(
      roofs.some(
        (r) =>
          r.sourceId === "osm/way/154202660" ||
          r.sourceId === "osm/way/154202613" ||
          r.sourceId === "osm/way/154202607",
      ),
    ).toBe(true);
    const building = features.find(
      (f) => f.properties.id === "osm/way/97181956",
    );
    expect(building).toBeDefined();
    const world = geometry(campus, 2000, [building!], () => 0);
    const roof = world.colliders.find((c) => c.roofField)!;
    expect(roof?.roofField).toBeDefined();
    const contact = new Physics([roof]);
    const triangles = roof.roofField!.triangles;
    let areaSum = 0,
      tested = 0;
    for (let i = 0; i < triangles.length; i += 9) {
      const v = triangles.subarray(i, i + 9);
      areaSum +=
        Math.abs(
          (v[3] - v[0]) * (v[7] - v[1]) - (v[4] - v[1]) * (v[6] - v[0]),
        ) / 2;
      if (i % 90) continue;
      const x = (v[0] + v[3] + v[6]) / 3,
        z = (v[1] + v[4] + v[7]) / 3,
        y = roof.top - (v[2] + v[5] + v[8]) / 3;
      if (y < roof.top - 1) {
        expect(contact.blocked(x, z, y - 0.12, y + 0.1, 0)).toBe(true);
        expect(contact.blocked(x, z, y + 0.12, y + 1, 0)).toBe(false);
        tested++;
      }
    }
    expect(areaSum / Math.abs(area(roof.rings[0]))).toBeCloseTo(1, 4);
    expect(tested).toBeGreaterThan(12);
    console.info("Reconstructed Church Street Structure", {
      triangles: triangles.length / 9,
      collisionComparisons: tested,
      squareMetres: Math.round(areaSum),
    });
    expect(
      measuredRoof(
        building!.properties.id,
        roof.rings[0].map(([x, z]) => [x + 4, z]),
        campus,
        roof.top,
      ),
    ).toBeUndefined();
  } finally {
    db.close();
  }
});

test("Reality View uses the geographic fallback on imagery failure and recovers on profile reselection", async ({
  page,
}) => {
  test.setTimeout(110_000);
  await page.setViewportSize({ width: 860, height: 620 });
  // Register the failure listener before the first transition into Reality View,
  // including on machines that choose that profile automatically at startup.
  await page.addInitScript(() =>
    localStorage.setItem("sherpai.realworld.graphics", "Low"),
  );
  const asset = /\/realworld\/capture\/naip-2024\.webp(?:\?|$)/;
  await page.route(asset, (r) => r.abort());
  await page.goto("/maps/realworld-simulation");
  // This campus window has registered imagery and point returns. Keep the
  // repeated shader changes within the software renderer's scene budget.
  await chooseSceneRadius(page, 250);
  const world = page.locator(".rw-world[data-ready=true]");
  await expect(world).toBeVisible({ timeout: 30000 });
  const quality = page.getByLabel("Rendering profile");
  await page.getByText("Layers & graphics", { exact: true }).click();
  await page
    .getByRole("checkbox", { name: "2024 aerial imagery · central Ann Arbor" })
    .check();
  for (let attempt = 0; attempt < 3; attempt++) {
    await Promise.all([
      page.waitForEvent("requestfailed", (request) =>
        asset.test(request.url()),
      ),
      quality.selectOption("Reality View"),
    ]);
    await expect(world).toHaveAttribute("data-capture-image", "unavailable", {
      timeout: 15000,
    });
    await quality.selectOption("Low");
  }
  await expect(
    page.getByRole("combobox", { name: "Player vehicle" }),
  ).toBeEnabled();
  await page.unroute(asset);
  await quality.selectOption("Reality View");
  await expect(world).toHaveAttribute("data-capture-image", "ready", {
    timeout: 15000,
  });
  await expect
    .poll(async () => Number(await world.getAttribute("data-capture-points")))
    .toBeGreaterThan(0);
});
