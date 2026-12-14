import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { analyzeTraffic } from "@/lib/api/traffic";
import Index from "./Index";

vi.mock("@/components/MapView", () => ({
  MapView: ({ destination }: { destination: [number, number] | null }) => (
    <output aria-label="Map destination">{destination?.join(", ")}</output>
  ),
}));
vi.mock("@/components/ui/slider", () => ({ Slider: () => null }));
vi.mock("@/lib/api/traffic", () => ({ analyzeTraffic: vi.fn() }));

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("keeps the route destination on the map after a failed analysis", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(analyzeTraffic).mockRejectedValueOnce(new Error("Analysis unavailable"));
  render(
    <MemoryRouter>
      <Index />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Driving route" }));
  const destination = await screen.findByLabelText("Map destination");
  expect(destination).toHaveTextContent("40.758, -73.9855");

  const analyze = screen.getByRole("button", { name: "Analyze Traffic" });
  fireEvent.click(analyze);
  await waitFor(() => expect(analyzeTraffic).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.getByRole("button", { name: "Analyze Traffic" })).toBeEnabled());
  expect(destination).toHaveTextContent("40.758, -73.9855");
});

test("editing the destination invalidates the previous route and road results", async () => {
  vi.mocked(analyzeTraffic).mockResolvedValueOnce({
    success: true,
    data: {
      roads: { total: 1, byType: { primary: 1 }, totalLength: 500 },
      intersections: 0,
      trafficSignals: 0,
      speedLimits: {},
      oneWayRoads: 0,
      parkingAreas: 0,
      busStops: 0,
      railwayStations: 0,
      bridgesAndTunnels: 0,
      roadDensity: 0,
      connectivityScore: 0,
      congestionScore: 0,
      congestionLevel: "Low",
    },
    metadata: {
      isRouteMode: true,
      center: { lat: 40.7128, lon: -74.006 },
      destination: { lat: 40.758, lon: -73.9855 },
      radiusMiles: null,
      elementsProcessed: 1,
      timestamp: "2026-12-03T16:00:00Z",
      routeDurationEstimateStr: null,
    },
  });
  render(
    <MemoryRouter>
      <Index />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Driving route" }));
  const destination = await screen.findByLabelText("Map destination");
  fireEvent.click(screen.getByRole("button", { name: "Analyze Traffic" }));
  const results = await screen.findByRole("region", { name: "Mapped road classes" });
  const latitude = screen.getByPlaceholderText("Lat");
  fireEvent.change(latitude, { target: { value: "40.81" } });
  expect(destination).toHaveTextContent("40.81, -73.9855");
  await waitFor(() => expect(results).not.toBeInTheDocument());
  fireEvent.change(latitude, { target: { value: "" } });
  expect(destination).toBeEmptyDOMElement();
});

test("cancelling a scan aborts its request and ignores a late completion", async () => {
  let resolve: (value: Awaited<ReturnType<typeof analyzeTraffic>>) => void;
  vi.mocked(analyzeTraffic)
    .mockClear()
    .mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
  render(
    <MemoryRouter>
      <Index />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Analyze Traffic" }));
  const signal = vi.mocked(analyzeTraffic).mock.calls[0][5];
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(signal.aborted).toBe(true);
  resolve({ success: false, error: "Old request" });
  await waitFor(() => expect(screen.getByRole("button", { name: "Analyze Traffic" })).toBeEnabled());
  expect(screen.queryByText("Old request")).not.toBeInTheDocument();
});

test("switching cities drops the NYC sample destination and accepts the stadium preset", async () => {
  render(
    <MemoryRouter>
      <Index />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Driving route" }));
  const destination = await screen.findByLabelText("Map destination");
  expect(destination).toHaveTextContent("40.758, -73.9855");
  fireEvent.click(screen.getByRole("button", { name: "Area radius" }));
  fireEvent.click(screen.getByRole("button", { name: "Ann Arbor" }));
  fireEvent.click(screen.getByRole("button", { name: "Driving route" }));
  expect(destination).toBeEmptyDOMElement();
  fireEvent.click(await screen.findByRole("button", { name: "Try Michigan Stadium" }));
  expect(destination).toHaveTextContent("42.2658, -83.7487");
});
