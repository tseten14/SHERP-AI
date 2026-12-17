import { afterEach, expect, it, vi } from "vitest";
import { datedTileUrl, fetchDatedTile, validComparisonDates } from "./datedImagery";

afterEach(() => vi.unstubAllGlobals());

it("uses the same WMTS grid, with rows before columns, for both dates", () => {
  expect(datedTileUrl("2024-06-15", 8, 68, 94)).toMatch(/2024-06-15\/GoogleMapsCompatible_Level9\/8\/94\/68\.jpeg$/);
  expect(validComparisonDates("2024-06-15", "2024-06-16")).toBe(true);
  expect(validComparisonDates("2024-02-30", "2024-06-16")).toBe(false);
  expect(validComparisonDates("2024-06-16", "2024-06-15")).toBe(false);
});

it("withholds pixels if NASA supplies a different acquisition date or an unavailable tile", async () => {
  const bitmap = vi.fn();
  vi.stubGlobal("createImageBitmap", bitmap);
  for (const response of [
    new Response(null, {status: 404}),
    new Response(null, {headers: {"layer-time-actual": "2024-06-14T00:00:00Z"}}),
  ]) {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    await expect(fetchDatedTile("2024-06-15", 8, 68, 94, new AbortController().signal)).rejects.toThrow("unavailable");
  }
  expect(bitmap).not.toHaveBeenCalled();
});
