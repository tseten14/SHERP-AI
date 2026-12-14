import { test, expect } from "@playwright/test";

test("task search opens a tool, restores the switcher and clears old filters", async ({
  page,
}) => {
  await page.goto("/");
  const search = page.getByRole("searchbox", { name: "Find a workspace" });
  await search.focus();
  await search.fill("no-such-tool");
  await expect(page.getByRole("status")).toContainText("No matching tools");
  await search.fill("measure");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.locator(".nav-map canvas")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(search).toBeFocused();
  await search.fill("etl");
  await search.press("ArrowDown");
  const link = page.getByRole("link", { name: "Data Ingestion Pipeline", exact: true });
  await expect(link).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".workspace-switcher summary")).toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(search).toHaveValue("");
  await expect(
    page.getByRole("link", { name: "World Simulation" }),
  ).toBeVisible();
});

test("Explore defers the catalog and recovers on retry without discarding layer choices", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/map/city", (route) =>
    ++calls === 1 ? route.fulfill({ status: 503 }) : route.continue(),
  );
  await page.goto("/map");
  await expect(page.getByRole("button", { name: "Save view" })).toBeEnabled({
    timeout: 30000,
  });
  expect(calls).toBe(0);
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(
    page.getByRole("button", { name: "Restore", exact: true }),
  ).toBeEnabled();
  await page.getByText("City layers", { exact: true }).click();
  const filter = page.getByRole("searchbox", { name: "Filter city layers" });
  await filter.fill("water");
  const water = page.getByRole("checkbox", { name: /Waterways/ });
  await water.uncheck();
  await page.getByRole("button", { name: "Retry catalog" }).click();
  await expect.poll(() => calls).toBe(2);
  await expect(water).not.toBeChecked();
  await page.getByRole("button", { name: "Reset layers" }).click();
  await expect(water).toBeChecked();
  await expect(filter).toHaveValue("");
});

test("the inventory preview and guide contents work with reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Zoom into inventory" }).click();
  await page.getByRole("button", { name: /150%/ }).click();
  await expect(page.getByRole("button", { name: /100%/ })).toBeVisible();
  await page.goto("/settings/user-guide");
  await page.getByRole("searchbox", { name: "Find a section" }).fill("driving");
  await page.locator(".settings-contents a").first().click();
  await expect(page).toHaveURL(/#.+/);
});

test("the developer guide allows keyboard scrolling of code samples", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings/developer-guide");
  const blocks = page.locator(".settings-guide-body pre");
  await expect(blocks.first()).toBeVisible();
  for (const block of await blocks.all())
    await expect(block).toHaveAttribute("tabindex", "0");
});
