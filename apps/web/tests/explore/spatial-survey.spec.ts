import { expect, test } from "@playwright/test";
import { surveyGeometry } from "../../src/components/navigation/survey";
import { projectedPath } from "../../src/features/realworld/trajectory";

test("survey measures open paths, closes polygon perimeters and rejects crossings", () => {
  const east = surveyGeometry(
    [
      [0, 0],
      [0.001, 0],
    ],
    "Distance",
  );
  expect(east.metres).toBeCloseTo(111.195, 2);
  expect(east.squareMetres).toBeNull();
  const triangle = surveyGeometry(
    [
      [0, 0],
      [0.001, 0],
      [0, 0.001],
    ],
    "Area",
  );
  expect(triangle.metres).toBeCloseTo(379.64, 1);
  expect(triangle.squareMetres).toBeCloseTo(6182.17, 0);
  const closedTriangle = surveyGeometry(
    [
      [0, 0],
      [0.001, 0],
      [0, 0.001],
      [0, 0],
    ],
    "Area",
  );
  expect(closedTriangle.invalid).toBe(false);
  expect(closedTriangle.metres).toBe(triangle.metres);
  expect(closedTriangle.squareMetres).toBe(triangle.squareMetres);
  const bow = surveyGeometry(
    [
      [0, 0],
      [1, 1],
      [0, 1],
      [1, 0],
    ],
    "Area",
  );
  expect(bow.invalid).toBe(true);
  expect(bow.squareMetres).toBeNull();
});

test("simulated trajectory follows the signed speed and angular velocity", () => {
  expect(projectedPath([10, 10], 0, 0, 0, 2.74)).toEqual([]);
  expect(projectedPath([10, 10], 0, 5, 0, 2.74).at(-1)).toEqual([10, -5]);
  expect(projectedPath([10, 10], 0, -5, 0, 2.74).at(-1)).toEqual([10, 25]);
  const turn = projectedPath([0, 0], 0, 2, Math.atan(2.74 / 5), 2.74).at(-1)!;
  expect(turn[0]).toBeCloseTo(5 * (1 - Math.cos(1.2)));
  expect(turn[1]).toBeCloseTo(-5 * Math.sin(1.2));
});

test("Explore measures map selections and switches to the standalone driving simulation", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/map", { waitUntil: "domcontentloaded" });
  // Wait for the client map to mount before submitting the search form.
  const canvas = page.locator(".nav-map canvas");
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  const search = page.getByRole("textbox", { name: "Find a place" });
  await search.fill("42.27695,-83.73825");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: "42.27695°, -83.73825°" }).click();
  await page.getByText("Measure and inspect", { exact: true }).click();
  const mode = page.getByRole("combobox", { name: "Map tool", exact: true });
  await mode.selectOption("Distance");
  const center = page.getByRole("button", { name: "Add map center" });
  await expect(center).toBeEnabled({ timeout: 30000 });
  await center.click();
  const bounds = (await canvas.boundingBox())!;
  await canvas.click({
    position: { x: bounds.width * 0.68, y: bounds.height * 0.48 },
  });
  await expect(page.locator(".survey-tools output")).toHaveText(
    /2 vertices · [1-9][\d,]* m/,
  );
  await mode.selectOption("Area");
  await canvas.click({
    position: { x: bounds.width * 0.74, y: bounds.height * 0.64 },
  });
  await expect(page.locator(".survey-tools output")).toHaveText(
    /3 vertices · [1-9][\d,]* m²/,
  );
  await page
    .getByRole("button", { name: "Count visible city objects" })
    .click();
  await expect(page.locator(".survey-count [role=status]")).toContainText(
    "Last count",
  );
  await page.getByRole("button", { name: "Undo point" }).click();
  await expect(page.locator(".survey-tools output")).toContainText(
    "Add at least three vertices",
  );
  await mode.selectOption("Inspect");
  await expect(page.locator(".survey-tools")).toContainText("WGS 84");
  await page.getByRole("button", { name: "Switch to 3D" }).click();
  await page.getByText("City layers", { exact: true }).click();
  const opacity = page.getByRole("slider", { name: "Building opacity" });
  await opacity.press("Home");
  await expect(opacity).toHaveValue("0");
  await page.getByText("Workspaces", { exact: true }).click();
  await page
    .getByRole("navigation", { name: "Project workspace" })
    .getByRole("link", { name: "Driving Simulation", exact: true })
    .click();
  await expect(page).toHaveURL(/\/maps\/realworld-simulation$/);
  await page.getByText("Workspaces", { exact: true }).click();
  await page
    .getByRole("navigation", { name: "Project workspace" })
    .getByRole("link", { name: "Explore Map", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Ann Arbor", exact: true }),
  ).toBeVisible();
});
