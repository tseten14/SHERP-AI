import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { AnalysisMetadata, TrafficAnalysis } from "@/lib/api/traffic";
import { AnalysisDashboard } from "./AnalysisDashboard";

const analysis: TrafficAnalysis = {
  roads: {
    total: 3,
    byType: { primary: 2, residential: 12, service: 4 },
    totalLength: 750,
  },
  intersections: 2,
  trafficSignals: 1,
  speedLimits: {},
  oneWayRoads: 0,
  parkingAreas: 0,
  busStops: 0,
  railwayStations: 0,
  bridgesAndTunnels: 0,
  roadDensity: 0,
  connectivityScore: 0,
  congestionScore: 21,
  congestionLevel: "Low",
};
const metadata: AnalysisMetadata = {
  isRouteMode: false,
  center: { lat: 42.28, lon: -83.74 },
  destination: null,
  radiusMiles: 0.1,
  elementsProcessed: 20,
  timestamp: "2026-12-03T16:00:00Z",
  routeDurationEstimateStr: null,
};

afterEach(cleanup);

it("charts the returned OSM way counts and labels missing live traffic", () => {
  const { rerender } = render(
    <AnalysisDashboard analysis={analysis} metadata={metadata} />,
  );
  const composition = within(
    screen.getByRole("region", { name: "Mapped road classes" }),
  );
  expect(
    composition.getByText("residential").nextElementSibling,
  ).toHaveTextContent("12");
  expect(composition.getByText("service").nextElementSibling).toHaveTextContent(
    "4",
  );
  expect(
    screen.getByText(/live congestion, speed and flow are unavailable/i),
  ).toBeVisible();

  rerender(
    <AnalysisDashboard
      analysis={{ ...analysis, roads: { ...analysis.roads, byType: {} } }}
      metadata={metadata}
    />,
  );
  expect(
    screen.queryByRole("region", { name: "Mapped road classes" }),
  ).toBeNull();
});
