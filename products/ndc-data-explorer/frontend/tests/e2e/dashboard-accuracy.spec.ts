/**
 * Verifies Dashboard Accuracy behavior so regressions cannot silently change a published value, evidence boundary, or user workflow.
 *
 * Read the owning guide before changing source, unit, authentication, or availability rules.
 */
import { test, expect } from "@playwright/test";
import { seedUgandaSession } from "./helpers";

// Live API checks run against the production build with USE_MOCK_DATA=false.
test("dashboard displays the actual all-sector API total and isolates district figures", async ({ page, request }) => {
  expect((await (await request.get("/api/v1/health")).json()).mock_mode).toBe(false);
  await page.goto("/");
  await page.getByRole("button", { name: "Uganda Open workspace", exact: true }).click();
  const response = page.waitForResponse((r) => r.url().includes("/emissions/dashboard") && r.status() === 200);
  await page.goto("/dashboard?sector=economy-wide&target=t0");
  const d = await (await response).json();
  const latest = d.total_timeseries.at(-1);
  expect(latest.value).toBe(d.total_co2e_mtco2e);
  // The value printed beside the observed chart must be the all-sector total,
  // not the smaller NDC-sector subset or a bundled sample value.
  const latestLabel = page.locator("[data-latest-value]");
  await expect(latestLabel).toContainText(latest.value.toLocaleString(undefined, { maximumFractionDigits: 2 }));
  await expect(page.locator(".recharts-bar-rectangle").first()).toBeVisible();
  await page.screenshot({ path: "test-results/dashboard-national-verified.png", fullPage: true });
  await expect(page.getByText("Uganda GHG National Inventory", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "District", exact: true }).click();
  await expect(page.getByText("District emissions are local context.", { exact: false })).toBeVisible();
  await expect(page.locator("[data-target-row=t0]").getByRole("progressbar")).toHaveAttribute("data-progress-available", "false");
  await expect(page.getByText("National-level indicator — district selection has no effect.", { exact: false })).toHaveCount(0);
  await page.screenshot({ path: "test-results/dashboard-district-accuracy.png", fullPage: true });
});

test("an unavailable dashboard cannot display fabricated economy-wide history or progress", async ({ page }) => {
  await page.route("**/api/v1/emissions/dashboard**", (route) => route.fulfill({ status: 503, json: { error: "upstream_unavailable" } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Uganda Open workspace", exact: true }).click();
  await page.goto("/dashboard?sector=economy-wide&target=t0");
  await expect(page.getByText("No data reported for this period", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Latest measured", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Uganda GHG National Inventory", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByText("Climate TRACE API unavailable", { exact: false })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("[data-target-row=t0]").getByRole("progressbar")).toHaveAttribute("data-progress-available", "false");
  await page.screenshot({ path: "test-results/dashboard-api-unavailable.png", fullPage: true });
});


test("simple progress bars match live Climate TRACE including genuine zeroes", async ({ page, request }) => {
  expect((await (await request.get("/api/v1/health")).json()).mock_mode).toBe(false);
  await seedUgandaSession(page, "Admin");
  const response = page.waitForResponse((r) => r.url().includes("/emissions/dashboard") && r.status() === 200);
  await page.goto("/dashboard");
  const dashboard = await (await response).json();
  for (const [sector, target] of [["energy", "t4"], ["transport", "t5"], ["waste", "t6"], ["ippu", "t7"]]) {
    const expected = dashboard.progress[sector].progress_pct;
    const row = page.locator(`[data-target-row=${target}]`);
    if (expected == null) {
      await expect(row.getByRole("progressbar")).toHaveAttribute("data-progress-available", "false");
    } else {
      const bar = row.getByRole("progressbar");
      await expect(bar).toHaveAttribute("aria-valuenow", String(Math.min(100, Math.max(0, expected))));
      await expect(row).toContainText(`${Math.round(expected)}%`);
      await expect(bar.locator("div")).toHaveAttribute("style", `width: ${Math.min(100, Math.max(0, expected))}%;`);
    }
  }
  await expect(page.locator("[data-target-row=t1]")).toContainText("Demo");
  await expect(page.locator('[data-target-row] [role="progressbar"][data-progress-available="true"]')).toHaveCount(11);
  await expect(page.getByRole("button", { name: "View source: UN statistics" })).toContainText("Connected");
  await expect(page.getByRole("button", { name: "View source: Emissions estimates" }).locator(".recharts-bar-rectangle").first()).toBeVisible();
  await page.getByRole("button", { name: "View source: UN statistics" }).click();
  await expect(page.getByRole("dialog", { name: "UN statistics" }).getByRole("img", { name: "Forest cover graph" })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("img", { name: "Electricity access graph" })).toBeVisible();
  for (const graph of await page.getByRole("dialog").getByRole("img", { name: /graph$/ }).all()) {
    await expect(graph.locator(".recharts-bar-rectangle").first()).toBeVisible();
    await expect(graph.locator(".recharts-line, .recharts-area")).toHaveCount(0);
  }
  await expect(page.getByRole("dialog").getByRole("link", { name: "UN SDG Global Database" }).first()).toHaveAttribute("href", "https://unstats.un.org/sdgs/dataportal");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  for (const [card, graph] of [["Emissions estimates", "Emissions over time graph"], ["National reports", "Land-sector emissions graph"], ["NDC targets", "2030 emissions limits graph"]]) {
    await page.getByRole("button", { name: `View source: ${card}` }).click();
    await expect(page.getByRole("dialog").getByRole("img", { name: graph, exact: true })).toBeVisible();
    for (const chart of await page.getByRole("dialog").getByRole("img", { name: /graph$/ }).all()) {
      await expect(chart.locator(".recharts-bar-rectangle").first()).toBeVisible();
      await expect(chart.locator(".recharts-line, .recharts-area")).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Close", exact: true }).click();
  }
  await page.screenshot({ path: "test-results/dashboard-simple-live.png", fullPage: true });
});
