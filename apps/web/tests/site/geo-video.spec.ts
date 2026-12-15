import { expect, test } from "@playwright/test";

test("Geo-Video keeps its Analysis position and workspace history", async ({
  page,
}) => {
  await page.goto("/");
  const directory = page.getByRole("region", { name: "Workspaces" });
  const links = await directory
    .locator("a")
    .evaluateAll((items) =>
      items
        .map((item) => item.getAttribute("href"))
        .filter((href) => href?.startsWith("/tools/")),
    );
  expect(links.slice(links.indexOf("/tools/a2-footprints"))).toEqual([
    "/tools/a2-footprints",
    "/tools/cv-scan-satellite",
    "/tools/geo-video",
    "/tools/thermalpredict-ai",
    "/tools/traffic-geoai",
    "/tools/ndc-data-explorer",
    "/tools/autonomy-roadmate",
  ]);
  await directory.getByRole("link", { name: "Geo-Video", exact: true }).click();
  await expect(page).toHaveURL("/tools/geo-video");
  await expect(
    page.getByRole("heading", { name: "Geo-Video", exact: true }),
  ).toBeVisible();
  await page.locator("#workspace-switcher").click();
  const menu = page.getByRole("navigation", { name: "Project workspace" });
  const group = menu
    .locator(".index-group")
    .filter({ has: page.getByText("Analysis", { exact: true }) });
  const active = group.getByRole("link", { name: "Geo-Video", exact: true });
  await expect(active).toHaveAttribute("aria-current", "page");
  await menu.getByRole("searchbox").fill("geovideo");
  await expect(active).toBeVisible();
  await page.keyboard.press("Escape");
  if (process.env.TEST_GEOVIDEO_LOCAL === "1") {
    const frame = page.frameLocator('iframe[title="Geo-Video"]');
    await expect(frame.locator("#browse")).toBeVisible({ timeout: 18000 });
    await expect(frame.locator("header")).toBeHidden();
    await expect(
      frame.getByRole("heading", { name: "Dashcam analysis" }),
    ).toBeVisible();
    for (const scheme of ["dark", "light"]) {
      const toggle = page.getByRole("button", {
        name: `Switch to ${scheme} mode`,
      });
      if (await toggle.isVisible()) await toggle.click();
      await expect(page.locator("html")).toHaveCSS("color-scheme", scheme);
      await expect(frame.locator("html")).toHaveCSS("color-scheme", scheme);
    }
  }
  await page.goBack();
  await expect(directory).toBeVisible();
});
