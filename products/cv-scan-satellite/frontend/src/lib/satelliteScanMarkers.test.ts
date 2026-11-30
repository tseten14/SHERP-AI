import { expect, it } from "vitest";
import { pixelToLatLng, usableMapBounds } from "./satelliteScanMarkers";

it("projects a high-latitude Web Mercator screenshot into WGS84", () => {
  const bounds = {west:-30,east:30,north:80,south:60};
  const mid = pixelToLatLng(200,100,bounds,400,200);
  expect(mid.lng).toBeCloseTo(0, 9);
  expect(mid.lat).toBeCloseTo(72.59014795, 6);
  expect(pixelToLatLng(400,200,bounds,400,200).lat).toBeCloseTo(60, 8);
  expect(usableMapBounds({...bounds, west:175,east:185})).toBe(false);
});
