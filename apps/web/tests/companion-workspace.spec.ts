import { expect, test } from "@playwright/test";

test("companion workspace keeps navigation on SherpAI at phone widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 850 });
  await page.goto("/tools/a2-footprints");
  const workspace = page.getByRole("region", {
    name: "A2 Building Footprints",
  });
  await workspace.getByText("Workspaces", { exact: true }).click();
  const nav = workspace.getByRole("navigation", { name: "Project workspace" });
  await expect(
    nav.getByRole("link", { name: "A2 Building Footprints" }),
  ).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Traffic GeoAI" }).click();
  await expect(page).toHaveURL("/tools/traffic-geoai");
  await expect(
    page.getByRole("heading", { name: "Traffic GeoAI", exact: true }),
  ).toBeVisible();
  expect(page.context().pages()).toEqual([page]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  const policy = await page.request.get("/tools/traffic-geoai");
  const map = await page.request.get("/map");
  expect(policy.headers()["content-security-policy"]).toContain("frame-src");
  expect(map.headers()["content-security-policy"]).not.toContain("frame-src");
});
