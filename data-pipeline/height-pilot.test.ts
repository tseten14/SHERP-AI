import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chooseHeight } from "./height-pilot.ts";
import { readLas, roofHeight } from "./lidar-heights.ts";

for (const format of [1, 6]) {
  test(
    "decodes first returns and ignores withheld points in LAS format " + format,
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "sherp-las-test-"));
      try {
        const start = 375;
        const recordLength = 30;
        const bytes = Buffer.alloc(start + recordLength * 2);
        bytes.write("LASF");
        bytes[24] = 1;
        bytes[25] = 4;
        bytes.writeUInt32LE(start, 96);
        bytes[104] = format;
        bytes.writeUInt16LE(recordLength, 105);
        bytes.writeBigUInt64LE(2n, 247);
        for (const offset of [131, 139, 147]) bytes.writeDoubleLE(0.01, offset);
        bytes.writeInt32LE(26000, start + 8);
        bytes[start + 14] = 1;
        const classOffset = format >= 6 ? 16 : 15;
        bytes[start + classOffset] = 2;
        bytes[start + recordLength + (format >= 6 ? 15 : classOffset)] =
          format >= 6 ? 4 : 130;
        const path = join(dir, "points.las");
        await writeFile(path, bytes);
        const output: unknown[] = [];
        await readLas(path, (point, classification, first) =>
          output.push([point, classification, first]),
        );
        assert.deepEqual(output, [[[0, 0, 260], 2, true]]);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
}

test("estimates metres above ground and rejects sparse or mixed returns", () => {
  const ground = [250.1, 250.1, 250.2, 250.3, 250.4, 250.4, 250.4, 250.5];
  const roof = [263, 263, 263.1, 263.1, 263.3, 263.4, 263.5, 263.5];
  assert.equal(roofHeight(roof, ground)?.height_m, 12.9);
  assert.equal(roofHeight(roof.slice(0, 7), ground), undefined);
  assert.equal(
    roofHeight(
      roof.map((v, i) => (i > 3 ? v + 16 : v)),
      ground,
    ),
    undefined,
  );
});

test("prefers explicit heights and retains level estimates on old lidar conflicts", () => {
  const props = {
    id: "osm/way/1",
    source_id: "way/1",
    name: "",
    subclass: "office",
    height_m: 45,
    base_m: 0,
    height_basis: "OSM height",
    tags: {},
  };
  const sample = {
    height_m: 11,
    roof_points: 150,
    ground_cells: 16,
    roof_spread_m: 0.2,
    ground_spread_m: 0.4,
  };
  assert.equal(chooseHeight(props, sample).properties.height_m, 45);
  assert.equal(
    chooseHeight(
      { ...props, height_basis: "Estimated from OSM levels" },
      sample,
    ).properties.height_m,
    45,
  );
  assert.equal(
    chooseHeight(
      { ...props, height_m: 7, height_basis: "Estimated from footprint area" },
      sample,
    ).properties.height_m,
    11,
  );
  assert.equal(
    chooseHeight(
      {
        ...props,
        height_m: 7,
        height_basis: "Estimated from footprint area",
        tags: { start_date: "2021-08" },
      },
      sample,
    ).properties.height_m,
    7,
  );
});
