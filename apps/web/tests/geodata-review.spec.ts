import { expect, test } from "@playwright/test";

test("validates a CSV privately, publishes and opens its pinned overlay", async ({
  page,
  request,
}, info) => {
  test.skip(
    process.env.SHERPAI_GEODATA_E2E !== "1",
    "Needs disposable GeoData cluster",
  );
  test.setTimeout(90000);
  await page.goto("/tools/geodata-engine");
  const panel = page.getByRole("region", { name: "Ingestion pipeline" });
  await panel.getByLabel("Source file").setInputFiles({
    name: "survey.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "id,feature_type,longitude,latitude,label\n001,bridge,-83.743,42.281,Sample",
    ),
  });
  await expect(panel.getByLabel("Dataset ID")).toHaveValue("survey");
  await panel.getByLabel("Map ID", { exact: true }).fill("survey");
  await panel.getByLabel("Source name").fill("Synthetic QA");
  await panel.getByRole("button", { name: "Validate dataset" }).click();
  await expect(panel.getByText("Review before saving")).toBeVisible({
    timeout: 30000,
  });
  const path = "/api/geodata/v1/maps/survey/snapshot";
  expect((await request.get(path)).status()).toBe(404);
  await panel.getByRole("button", { name: "Publish map version" }).click();
  await expect(panel.getByText("Ingestion completed.")).toBeVisible();
  const snapshot = await (await request.get(path)).json();
  expect(snapshot.features[0].id).toBe("001");
  const canvas = page.getByRole("region", {
    name: "Map snapshot",
    exact: true,
  });
  await expect(canvas).toHaveAttribute("data-overlay-rendered", "true", {
    timeout: 15000,
  });
  await canvas.click();
  await expect(page.getByLabel("Inspect feature")).toHaveValue("001");
  await page.getByLabel("Inspect feature").selectOption("001");
  await expect(page.getByText(/"label": "Sample"/)).toBeVisible();
  await page.getByRole("button", { name: "Use visible area" }).click();
  await expect(page.getByText(/Showing 1 of 1 feature/)).toBeVisible();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await panel.getByLabel("Purpose").selectOption("update");
  await panel.getByLabel("Source file").setInputFiles({
    name: "update.geojson",
    mimeType: "application/geo+json",
    buffer: Buffer.from(
      JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            id: "001",
            geometry: { type: "Point", coordinates: [-83.742, 42.281] },
            properties: { feature_type: "bridge", label: "Updated" },
          },
        ],
      }),
    ),
  });
  await panel.getByRole("button", { name: "Validate dataset" }).click();
  await panel.getByRole("button", { name: "Publish map version" }).click();
  await expect(page.getByText(/"label": "Updated"/)).toBeVisible();
  await page.getByLabel("Compare with").selectOption(snapshot.version_id);
  await expect(page.getByText(/1 modified/)).toBeVisible();
  await page
    .getByRole("combobox", { name: "Version", exact: true })
    .selectOption(snapshot.version_id);
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain(snapshot.version_id);
    await dialog.accept();
  });
  await page
    .getByRole("button", { name: "Restore selected as new version" })
    .click();
  await expect(
    page.getByText("Restored the selected contents as a new map version."),
  ).toBeVisible();
  const restored = await (await request.get(path)).json();
  expect(restored.version_id).not.toBe(snapshot.version_id);
  expect(restored.features).toEqual(snapshot.features);
  await page
    .getByRole("combobox", { name: "Version", exact: true })
    .selectOption(snapshot.version_id);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Explore", exact: true }).click();
  await page.screenshot({ path: info.outputPath("explore.png") });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 880 });
  await page.getByRole("link", { name: "Open in Driving Simulation" }).click();
  await expect(
    page
      .getByRole("region", { name: "GeoData map overlay" })
      .getByRole("status"),
  ).toHaveText("GeoData overlay · 1 features", { timeout: 45000 });
  await expect(
    page.getByLabel("Roads, GeoData overlay, and your current position"),
  ).toHaveAttribute("data-geodata-version", snapshot.version_id);
});

test("keyboard review blocks invalid surveys and saves an observation after correction", async ({
  page,
  request,
}) => {
  test.skip(
    process.env.SHERPAI_GEODATA_E2E !== "1",
    "Needs disposable GeoData cluster",
  );
  await page.goto("/tools/geodata-engine");
  const panel = page.getByRole("region", { name: "Ingestion pipeline" });
  const upload = (x: string) =>
    panel
      .getByLabel("Source file")
      .setInputFiles({
        name: "evidence.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          "id,feature_type,longitude,latitude\n001,bridge," + x + ",42",
        ),
      });
  await upload("999");
  await panel.getByLabel("Purpose").selectOption("observation");
  await panel.getByLabel("Source name").fill("Synthetic survey");
  const validate = panel.getByRole("button", { name: "Validate dataset" });
  await validate.press("Enter");
  await expect(panel.getByText("Validation failed")).toBeFocused();
  const save = panel.getByRole("button", { name: "Save observation" });
  await expect(save).toHaveCount(0);
  await panel.getByRole("button", { name: "Edit import" }).press("Enter");
  await upload("-83");
  await validate.press("Enter");
  await expect(panel.getByText("Review before saving")).toBeFocused();
  await save.press("Enter");
  await expect(panel.getByText(/^obs_/)).toBeVisible();
  const observations = await request.get("/api/geodata/v1/observations");
  expect((await observations.json()).total).toBe(1);
});
