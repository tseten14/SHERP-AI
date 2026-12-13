import { readFile } from "node:fs/promises";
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
  const stages = page.getByRole("navigation", { name: "ETL stages" });
  const stage = (name: string) =>
    stages.getByRole("button", { name, exact: true });
  await expect(stage("Input")).toHaveAttribute("aria-current", "step");
  await panel.getByLabel("Source file").setInputFiles({
    name: "survey.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "id,feature_type,longitude,latitude,label\n001,bridge,-83.743,42.281,Sample",
    ),
  });
  await expect(panel.getByLabel("Dataset ID")).toHaveValue("survey");
  await panel.getByLabel("Map ID", { exact: true }).fill("survey");
  await panel.getByText("Source metadata", { exact: true }).click();
  await panel.getByLabel("Source name").fill("Synthetic QA");
  await expect(page.getByRole("region", { name: "Input map" })).toContainText(
    "1 features",
  );
  await panel.getByRole("button", { name: "Validate dataset" }).click();
  await expect(stage("Processing")).toHaveAttribute("aria-current", "step");
  await expect(panel.getByText("Review before saving")).toBeVisible({
    timeout: 30000,
  });
  await expect(
    page.getByRole("region", { name: "Processing map" }),
  ).toContainText("1 features");
  const path = "/api/geodata/v1/maps/survey/snapshot";
  expect((await request.get(path)).status()).toBe(404);
  await panel.getByRole("button", { name: "Publish map version" }).click();
  await expect(stage("Results")).toHaveAttribute("aria-current", "step");
  await expect(page.getByRole("region", { name: "Results map" })).toContainText(
    "1 features",
  );
  const downloadReady = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Download GeoJSON" }).click();
  const download = await downloadReady;
  expect(download.suggestedFilename()).toBe("survey-processed.geojson");
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  expect(JSON.parse(await readFile(downloadPath!, "utf8"))).toEqual({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        id: "001",
        geometry: { type: "Point", coordinates: [-83.743, 42.281] },
        properties: { feature_type: "bridge", label: "Sample" },
      },
    ],
  });
  const snapshot = await (await request.get(path)).json();
  expect(snapshot.features[0].id).toBe("001");
  const libraryToggle = page.getByText("Published maps and history", {
    exact: true,
  });
  await libraryToggle.click();
  const preview = page.getByRole("region", { name: "Map version preview" });
  await preview
    .getByRole("combobox", { name: "Map", exact: true })
    .selectOption("survey");
  const canvas = preview.getByRole("region", {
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
  await panel.getByRole("button", { name: "Start another import" }).click();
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
  await panel.getByLabel("Map ID", { exact: true }).fill("survey");
  await panel.getByRole("button", { name: "Validate dataset" }).click();
  await panel.getByRole("button", { name: "Publish map version" }).click();
  await expect(
    panel.getByRole("button", { name: "Download GeoJSON" }),
  ).toBeVisible();
  expect(
    (await (await request.get(path)).json()).features[0].properties.label,
  ).toBe("Updated");
  await libraryToggle.click();
  await preview
    .getByRole("combobox", { name: "Map", exact: true })
    .selectOption("survey");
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
  await page.screenshot({ path: info.outputPath("explore.png") });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 880 });
  await preview
    .getByRole("link", { name: "Open in Driving Simulation" })
    .click();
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
    panel.getByLabel("Source file").setInputFiles({
      name: "evidence.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "id,feature_type,longitude,latitude\n001,bridge," + x + ",42",
      ),
    });
  await upload("999");
  await panel.getByLabel("Purpose").selectOption("observation");
  await panel.getByText("Source metadata", { exact: true }).click();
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
  await expect(
    panel.getByRole("button", { name: "Download GeoJSON" }),
  ).toBeVisible();
  const observations = await request.get("/api/geodata/v1/observations");
  expect((await observations.json()).total).toBe(1);
});
