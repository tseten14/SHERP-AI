import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ObservedThermal } from "./ObservedThermal";

afterEach(cleanup);
it("inspects paired pixels, changes dates and exposes qualified source metadata", () => {
  render(<ObservedThermal />);
  fireEvent.click(screen.getByRole("button", { name: "Change" }));
  const info = within(
    screen.getByRole("complementary", { name: "Observed cell details" }),
  );
  expect(info.getByText("-0.4 °C")).toBeVisible();
  const grid = within(
    screen.getByRole("group", { name: "MODIS raster cells" }),
  );
  const first = grid.getAllByRole("button")[0];
  fireEvent.keyDown(first, { key: "ArrowRight" });
  expect(grid.getAllByRole("button")[1]).toHaveFocus();
  fireEvent.click(grid.getAllByRole("button")[40]);
  expect(info.getAllByText("Masked")).toHaveLength(3);
  fireEvent.change(screen.getByLabelText("Quality filter"), {
    target: { value: "produced" },
  });
  expect(info.getByText("+0.5 °C")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Later composite"), {
    target: { value: "2" },
  });
  expect(info.getByText("-0.3 °C")).toBeVisible();
  expect(screen.getAllByText(/SHA-256 [0-9a-f]{64}/)).toHaveLength(2);
});
