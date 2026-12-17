import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { RouteData } from "@/lib/api/traffic";
import { RouteComparison } from "./RouteComparison";

const route = (durationSeconds: number, miles: number): RouteData => ({
  durationSeconds,
  distanceMeters: miles * 1609.344,
  coordinates: [
    [42, -83],
    [43, -83],
  ],
});

afterEach(cleanup);

it("preserves order, compares against a faster alternative and delegates focus", () => {
  const routes = [route(630, 4), route(600, 5), route(660, 6)];
  const onSelect = vi.fn();
  const { rerender } = render(<RouteComparison routes={routes} selectedIndex={0} onSelect={onSelect} />);
  const [primary, faster, longer] = screen.getAllByRole("button");
  expect(primary).toHaveTextContent("10 min 30 sec · 4.0 mi");
  expect(primary).toHaveTextContent("+30 sec · 1.0 mi shorter · Shortest");
  expect(faster).toHaveTextContent("Fastest");
  expect(longer).toHaveTextContent("+1 min · 1.0 mi longer");
  expect(primary).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(faster);
  expect(onSelect).toHaveBeenCalledWith(1);
  rerender(<RouteComparison routes={routes} selectedIndex={1} onSelect={onSelect} />);
  expect(faster).toHaveAttribute("aria-pressed", "true");
  expect(primary).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByText(/OSRM estimates exclude live traffic/)).toHaveTextContent(
    /map focus only.*primary route/i,
  );
});

it("identifies ties and avoids an arbitrary distance baseline", () => {
  render(
    <RouteComparison
      routes={[route(60, 2), route(60, 1), route(60.3, 1)]}
      selectedIndex={0}
      onSelect={vi.fn()}
    />,
  );
  expect(screen.getAllByText(/Tied fastest/)).toHaveLength(2);
  expect(screen.getAllByText(/Tied shortest/)).toHaveLength(2);
  expect(screen.getByText(/\+<1 sec/)).toBeVisible();
  expect(screen.queryByText(/shorter|longer/)).toBeNull();
});

it("withholds rankings only for incomplete metrics", () => {
  const { rerender } = render(
    <RouteComparison routes={[route(NaN, 1), route(12, 2)]} selectedIndex={0} onSelect={vi.fn()} />,
  );
  expect(screen.getByText(/Time unavailable/)).toBeVisible();
  expect(screen.queryByText(/fastest/i)).toBeNull();
  expect(screen.getByText("Shortest")).toBeVisible();
  rerender(
    <RouteComparison routes={[route(60, -1), route(61, Infinity)]} selectedIndex={0} onSelect={vi.fn()} />,
  );
  expect(screen.getAllByText(/Distance unavailable/)).toHaveLength(2);
  expect(screen.queryByText(/shortest/i)).toBeNull();
  expect(screen.getByText("Fastest")).toBeVisible();
});

it("hides empty results and omits rankings for a single route", () => {
  const { container, rerender } = render(<RouteComparison routes={[]} selectedIndex={0} onSelect={vi.fn()} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<RouteComparison routes={[route(20, 0.03)]} selectedIndex={0} onSelect={vi.fn()} />);
  expect(screen.getByRole("button")).toHaveTextContent("20 sec · <0.1 mi");
  expect(screen.queryByText(/fastest|shortest/i)).toBeNull();
});

it("keeps unknown city signal coverage distinct from an observed zero", () => {
  render(
    <RouteComparison
      routes={[
        { ...route(60, 0.8), engine: "Valhalla", nearbySignals: [] },
        { ...route(75, 1.1), engine: "Valhalla" },
      ]}
      selectedIndex={0}
      onSelect={vi.fn()}
    />,
  );
  expect(screen.getByText(/0 signals nearby/)).toBeVisible();
  expect(screen.getByText(/Signal coverage unavailable/)).toBeVisible();
  expect(screen.getByText(/Valhalla estimates/)).toBeVisible();
  expect(screen.queryByText(/primary route/i)).toBeNull();
});
