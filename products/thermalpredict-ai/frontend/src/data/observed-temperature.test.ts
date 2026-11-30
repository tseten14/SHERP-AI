import { describe, expect, it } from "vitest";
import {
  cellCenter,
  readCell,
  snapshot,
  temperature,
} from "./observed-temperature";

describe("archived MOD11A2 retrievals", () => {
  it("converts integer kelvin counts and filters missing, unsuitable and other-quality retrievals", () => {
    expect(temperature(15000, 0)).toBeCloseTo(26.85);
    expect(temperature(15000, 81)).toBeNull();
    expect(temperature(15000, 81, true)).toBeCloseTo(26.85);
    for (const input of [0, -1, 7499, 65536, NaN])
      expect(temperature(input, 0, true)).toBeNull();
    for (const qc of [2, 3, 255, NaN, -1, 256])
      expect(temperature(15000, qc, true)).toBeNull();
    expect(temperature(15000, 4)).toBeNull();
  });
  it("reproduces dates, aligned differences and the real coverage of the archived pair", () => {
    const [a, b, c] = snapshot.composites;
    expect([a.start, b.start, c.start]).toEqual([
      "2024-07-03",
      "2024-07-11",
      "2024-07-19",
    ]);
    expect(readCell(a, b, 0, false).difference).toBeCloseTo(-0.42);
    expect(readCell(a, b, 40, false).difference).toBeNull();
    expect(readCell(a, b, 40, true).difference).toBeCloseTo(0.54);
    expect(
      a.LST_Day_1km.filter(
        (_, i) => readCell(a, b, i, false).difference !== null,
      ),
    ).toHaveLength(22);
  });
  it("converts native-grid pixel centers with north-to-south row order", () => {
    expect(cellCenter(40).lat).toBeCloseTo(42.27917, 4);
    expect(cellCenter(40).lon).toBeCloseTo(-83.73591, 4);
    expect(cellCenter(0).lat).toBeGreaterThan(cellCenter(72).lat);
    expect(cellCenter(0).lon).toBeLessThan(cellCenter(8).lon);
  });
});
