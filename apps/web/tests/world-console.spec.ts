import { expect, test } from "@playwright/test";

test("World Simulation offers recovery if the renderer fails to load", async ({ page }) => {
  await page.route("https://unpkg.com/**", (route) => route.abort());
  await page.route("**/gaming-simulation/js/main.js", (route) => route.abort());
  await page.goto("/gaming-simulation/index.html");
  await expect(page.getByText(/The 3D engine could not start/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload scene" })).toBeVisible();
});
