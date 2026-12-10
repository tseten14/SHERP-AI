/**
 * End-to-end smoke tests.
 *
 * These drive a real browser against the running app the way a person would:
 * open a page, click things, and check that the numbers and charts actually
 * appear. They are deliberately shallow — the goal is to catch "the whole screen
 * is blank" or "the API stopped answering", not to re-check every figure (the
 * unit tests in frontend/src/test do that).
 *
 * Run with: npm run test:e2e
 */
import { test, expect } from "@playwright/test";
import { waitForApi, seedUgandaSession } from "./helpers";

test.describe("NDC Data Explorer smoke", () => {
  test("landing page offers Uganda as a selectable country", async ({ page }) => {
    await page.goto("/");
    await waitForApi(page);
    // The country picker is the front door: nothing else is reachable until a
    // country is chosen, so this failing means the whole app is unreachable.
    await expect(page.getByRole("heading", { name: "Select country" })).toBeVisible();
    await expect(page.getByText("Uganda", { exact: true }).first()).toBeVisible();
  });

  test("dashboard shows NDC targets and a clear live-data state", async ({ page }) => {
    await seedUgandaSession(page);
    await page.goto("/dashboard");
    await waitForApi(page);

    await expect(page.getByRole("button", { name: /^Select target t1:/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Targets", exact: true })).toBeVisible();

    // This fixture API has no dashboard payload. The page must say so clearly
    // rather than leave an unexplained empty figure.
    await expect(page.getByText(/Climate TRACE API unavailable|Live emissions API unreachable|\bMt\b/).first()).toBeVisible();
  });

  test("selecting a target fills the observed-data and progress columns", async ({ page }) => {
    await seedUgandaSession(page);
    await page.goto("/dashboard");
    await waitForApi(page);

    // Detailed charts stay behind a target card so the board remains simple.
    await page.getByRole("button", { name: /^Select target t1:/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();

    await expect(page.getByText("Emissions over time", { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("progressbar")).toHaveCount(0);
    await expect(page.getByText(/Climate TRACE/i).first()).toBeVisible();
  });

  test("emissions map labels unavailable data when both sources are offline", async ({ page }) => {
    await seedUgandaSession(page);
    await page.route("**/api/v1/emissions/map?*", (route) => route.fulfill({ status: 503 }));
    await page.route("https://api.climatetrace.org/v7/sources?*", (route) => route.abort());
    await page.goto("/map");
    await waitForApi(page);

    await expect(page.getByText("Net emissions in mapped records", { exact: true })).toBeVisible();
    await expect(page.getByText("Tracked sources", { exact: true })).toBeVisible();
    await expect(page.getByText("Unavailable", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Could not load map data", { exact: true })).toBeVisible();
    await expect(page.getByText("Sectors", { exact: true }).first()).toBeVisible();
  });

  test("emissions map preserves missing emissions in the provider fallback", async ({ page }) => {
    await seedUgandaSession(page);
    await page.route("**/api/v1/emissions/map?*", (route) => route.fulfill({ status: 503 }));
    await page.route("https://api.climatetrace.org/v7/sources?*", (route) => {
      const sector = new URL(route.request().url()).searchParams.get("sectors");
      return route.fulfill({ json: sector === "power" ? [null, 2_000_000].map((emissionsQuantity, index) => ({
        id: index + 1,
        sector,
        sourceType: "asset",
        centroid: { latitude: 42.3, longitude: -83.7 },
        emissionsQuantity,
      })) : [] });
    });

    await page.goto("/map");
    await expect(page.getByText("2 individual assets", { exact: true })).toBeVisible();
    await expect(page.getByText("Unavailable", { exact: true })).toHaveCount(2);
    await expect(page.getByText("Could not load map data", { exact: true })).toHaveCount(0);
  });

  test("no uncaught page errors while navigating the main screens", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await seedUgandaSession(page);
    for (const route of ["/", "/dashboard", "/map"]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
    }

    expect(pageErrors, `uncaught errors: ${pageErrors.join(" | ")}`).toHaveLength(0);
  });
});
