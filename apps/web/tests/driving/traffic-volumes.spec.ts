import { expect, test } from "@playwright/test";
import volumes from "../../src/features/realworld/traffic-volumes.json";

test("Ann Arbor's 2025 volume export preserves missing and measured commercial counts", () => {
  // Both records were checked against their MDOT object IDs on November 29, 2026.
  expect(volumes["osm/way/1043658039"]).toEqual([1549, 0, 177686]);
  expect(volumes["osm/way/1049829113"]).toEqual([796, null, 217979]);
  for (const [way, [aadt, commercial, section]] of Object.entries(volumes)) {
    expect(way).toMatch(/^osm\/way\/\d+$/);
    expect(Number.isInteger(section)).toBe(true);
    expect(Number.isInteger(aadt) && aadt! > 0).toBe(true);
    if (commercial !== null)
      expect(
        Number.isInteger(commercial) && commercial >= 0 && commercial <= aadt!,
      ).toBe(true);
  }
});
