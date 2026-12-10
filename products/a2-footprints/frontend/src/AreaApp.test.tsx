import { useEffect } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { FeatureCollection } from "geojson";
import type { BBox } from "./lib/layerScope";
import AreaApp from "./AreaApp";

vi.mock("./App", () => ({ default: () => <div>Review workspace</div> }));
vi.mock("./components/FootprintMap", () => ({
  default: ({ confirmed, onViewportChange }: {
    confirmed: FeatureCollection | null;
    onViewportChange: (bounds: BBox) => void;
  }) => {
    useEffect(() => onViewportChange([-83.8, 42.25, -83.72, 42.32]), [onViewportChange]);
    return <div>{confirmed && `${confirmed.features.length} confirmed footprint`}</div>;
  },
}));

afterEach(() => vi.unstubAllGlobals());

it("opens the map with only confirmed footprints and no review workspace", async () => {
  const request = vi.fn().mockResolvedValue(Response.json({
    type: "FeatureCollection",
    features: [{ type: "Feature", geometry: null, properties: { status: "confirmed" } }],
  }));
  vi.stubGlobal("fetch", request);

  render(<MemoryRouter initialEntries={["/"]}><AreaApp /></MemoryRouter>);

  expect(await screen.findByRole("heading", { name: "Ann Arbor confirmed buildings" })).toBeVisible();
  expect(await screen.findByText("1 confirmed footprint")).toBeVisible();
  expect(screen.queryByText("Review workspace")).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(1);
  const url = new URL(request.mock.calls[0][0], "http://localhost");
  expect(url.pathname).toBe("/api/detections");
  expect(url.searchParams.get("status")).toBe("confirmed");
  expect(url.searchParams.has("bbox")).toBe(true);
});

it("keeps access to the review workspace at its own route", async () => {
  render(<MemoryRouter initialEntries={["/ann_arbor/review"]}><AreaApp /></MemoryRouter>);
  expect(await screen.findByText("Review workspace")).toBeVisible();
});
