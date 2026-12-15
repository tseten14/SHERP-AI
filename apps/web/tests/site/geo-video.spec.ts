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
  if (process.env.TEST_GEOVIDEO_LOCAL === "1") {
    const frame = page.frameLocator('iframe[title="Geo-Video"]');
    await expect(frame.locator("#browse")).toBeVisible({ timeout: 18000 });
  }
  await page.goBack();
  await expect(directory).toBeVisible();
});
