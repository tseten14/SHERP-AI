import { expect, test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { archiveScenePoints } from "../../src/lib/map/archive-scene-points";
import { releaseProvenance } from "../../src/lib/map/release-provenance";

test("archive spatial index returns the published tree and respects exact point bounds", () => {
  const db = new DatabaseSync(resolve("map-data/ann-arbor.mbtiles"), {
    readOnly: true,
  });
  try {
    const x = -83.7326891,
      y = 42.2996632;
    const records = archiveScenePoints(db, [x, y, x, y], 20);
    expect(records.map((f) => f.properties.id)).toContain("ann_arbor_trees/1");
    expect(archiveScenePoints(db, [x + 1e-7, y, x + 2e-7, y], 20)).toEqual([]);
    expect(archiveScenePoints(db, [-1, -1, 1, 1], 20)).toEqual([]);
  } finally {
    db.close();
  }
});

test("release provenance distinguishes a source snapshot from unknown acquisition dates", () => {
  const [osm, trees] = releaseProvenance({
    sources: ["osm", "ann_arbor_trees"],
    built_on: "2026-11-23",
    osm_timestamp: "2026-11-22T21:20:48Z",
  });
  expect(osm.sourceSnapshot).toBe("2026-11-22T21:20:48Z");
  expect(trees.sourceSnapshot).toBeNull();
  expect(trees.acquisitionDate).toBeNull();
  expect(trees.confidence).toBeNull();
});
