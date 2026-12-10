import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";
import { analyzeTraffic } from "@/lib/api/traffic";
import Index from "./Index";

vi.mock("@/components/MapView", () => ({
  MapView: ({ destination }: { destination: [number, number] | null }) => (
    <output aria-label="Map destination">{destination?.join(", ")}</output>
  ),
}));
vi.mock("@/components/ui/slider", () => ({ Slider: () => null }));
vi.mock("@/lib/api/traffic", () => ({ analyzeTraffic: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("keeps the route destination on the map after a failed analysis", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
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
