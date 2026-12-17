/**
 * National emissions-map countries (USA, CAN, …) must resolve before Uganda district lookup.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import emissionsMapStates from "../../shared/emissionsMapStates.json" with { type: "json" };

vi.mock("../services/climatetrace.js", () => ({
  getEmissionSourcesForMap: vi.fn(async ({ gadmId, year }) => ({
    gadm_id: gadmId,
    year,
    points: [],
    sectors: [],
    truncated: false,
    point_count: 0,
    asset_count: 0,
    total_mtco2e: null,
    missing_coordinates: 0,
    missing_emissions: 0,
  })),
  checkApiHealth: vi.fn(),
  getSources: vi.fn(),
  getSpatialConfidence: vi.fn(),
  getStateMapInventory: vi.fn(async (gadmId, year) => ({
    gadm_id: gadmId,
    year,
    total_mtco2e: 42,
  })),
}));

let server;
let base;

beforeAll(async () => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("USE_MOCK_DATA", "false");
  vi.stubEnv("LOG_LEVEL", "silent");
  const { createApp } = await import("../server/createApp.js");
  server = createServer(createApp());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server?.close(resolve));
  vi.unstubAllEnvs();
});

describe("GET /v1/emissions/map geography", () => {
  it.each(["USA", "CAN", "MEX", "NPL"])(
    "accepts national map country %s",
    async (country) => {
      const response = await fetch(
        `${base}/v1/emissions/map?gadm_id=${country}&year=2024`,
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.gadm_id).toBe(country);
      expect(body.geography).toBe("national");
      expect(body.error).toBeUndefined();
    },
  );

  it("still rejects unknown district names", async () => {
    const response = await fetch(
      `${base}/v1/emissions/map?district=NotARealPlace&year=2024`,
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: expect.stringMatching(/Unknown or unmapped district/),
    });
  });

  it("accepts all 50 states for both mapped sources and the statewide inventory", async () => {
    expect(new Set(emissionsMapStates.map(({ code }) => code)).size).toBe(50);
    for (const state of emissionsMapStates) {
      const query = `?gadm_id=${state.id}&year=2025`;
      const [map, inventory] = await Promise.all([
        fetch(`${base}/v1/emissions/map${query}`),
        fetch(`${base}/v1/emissions/map/state-inventory${query}`),
      ]);
      expect(map.status).toBe(200);
      expect(await map.json()).toMatchObject({
        gadm_id: state.id, geography: "state", state_name: state.name, total_mtco2e: null,
      });
      expect(inventory.status).toBe(200);
      expect(await inventory.json()).toMatchObject({
        gadm_id: state.id, year: 2025, state_name: state.name, total_mtco2e: 42,
      });
    }
    const { getEmissionSourcesForMap } = await import("../services/climatetrace.js");
    expect(getEmissionSourcesForMap).toHaveBeenCalledWith({ gadmId: "USA.23_1", year: 2025, sample: true });
  });

  it("rejects a non-state or an unsupported state inventory year", async () => {
    const [district, country, oldYear] = await Promise.all([
      fetch(`${base}/v1/emissions/map?gadm_id=USA.9_1&year=2025`),
      fetch(`${base}/v1/emissions/map/state-inventory?gadm_id=USA&year=2025`),
      fetch(`${base}/v1/emissions/map/state-inventory?gadm_id=USA.23_1&year=2020`),
    ]);
    expect(district.status).toBe(404);
    expect(country.status).toBe(404);
    expect(oldYear.status).toBe(400);
  });
});
