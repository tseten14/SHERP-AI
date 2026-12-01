/**
 * National emissions-map countries (USA, CAN, …) must resolve before Uganda district lookup.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";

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
});