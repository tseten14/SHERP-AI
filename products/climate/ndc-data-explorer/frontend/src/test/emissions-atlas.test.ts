/* Check atlas scaling, source selection and missing emissions values. */
import { describe, expect, it } from "vitest";
import type { MapSourcePoint } from "@/lib/api";
import { amount, beaconSize, netEmissions, pickSource } from "@/components/map/beacons";

function record(mtco2e: number | null): MapSourcePoint {
  return { mtco2e, id: 1, name: null, lat: 42, lng: -83, is_asset: true, sector: "power", subsector: null };
}

describe("Emissions atlas", () => {
  it("keeps net removals and never treats missing data as zero", () => {
    expect(netEmissions([record(3), record(-4)])).toBe(-1);
    expect(netEmissions([record(4), record(-4)])).toBe(0);
    expect(netEmissions([record(null), record(4)])).toBeNull();
    expect(netEmissions([])).toBeNull();
    expect(amount(null)).toBe("Unavailable");
    expect(amount(-0.45)).toBe("-450.0 kt");
  });

  it("uses a monotonic log scale with no upward spike for removals or missing estimates", () => {
    expect([0, -1, null].map(beaconSize)).toEqual([0, 0, 0]);
    expect(beaconSize(0.01)).toBeGreaterThan(0);
    expect(beaconSize(50)).toBeGreaterThan(beaconSize(1));
    expect(beaconSize(1)).toBeCloseTo(Math.log(11));
  });

  it("selects the nearest shaft or cap and leaves the ground between lights clickable", () => {
    const small = { x: 20, y: 90, top: 75, radius: 3, point: record(1) };
    const large = { x: 24, y: 96, top: 14, radius: 4, point: record(19) };
    const hits = [small, large];
    expect(pickSource(hits, 20, 79)).toBe(small.point);
    expect(pickSource(hits, 21, 55)).toBe(large.point);
    expect(pickSource(hits, 24, 12)).toBe(large.point);
    expect(pickSource(hits, 32, 78)).toBeNull();
    expect(pickSource(hits, 20, 120)).toBeNull();
  });
});
