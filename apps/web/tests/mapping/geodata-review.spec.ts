import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import inventory from "../../map-data/ann-arbor-bridges-2025.json";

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
  await expect(panel.getByLabel("Source file")).toBeEnabled();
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
  await expect(
    page.getByRole("region", { name: "Input map" }).getByRole("status"),
  ).toHaveText("1 feature");
  await panel.getByRole("button", { name: "Validate dataset" }).click();
  await expect(stage("Processing")).toHaveAttribute("aria-current", "step");
  await expect(panel.getByText("Review before saving")).toBeVisible({
    timeout: 30000,
  });
  await expect(
    page.getByRole("region", { name: "Processing map" }),
  ).toContainText("1 feature");
  const path = "/api/geodata/v1/maps/survey/snapshot";
  expect((await request.get(path)).status()).toBe(404);
  await panel.getByRole("button", { name: "Publish map version" }).click();
  await expect(stage("Results")).toHaveAttribute("aria-current", "step");
  await expect(page.getByRole("region", { name: "Results map" })).toContainText(
    "1 feature",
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
  await expect(panel.getByLabel("Source file")).toBeEnabled();
  await upload("999");
  await panel.getByLabel("Purpose").selectOption("observation");
  await panel.getByText("Source metadata", { exact: true }).click();
  await panel.getByLabel("Source name").fill("Synthetic survey");
  const validate = panel.getByRole("button", { name: "Validate dataset" });
  await validate.press("Enter");
  await expect(panel.getByText("Validation failed")).toBeFocused();
  await expect(
    panel
      .getByRole("table", { name: "Quality findings" })
      .locator("tbody tr")
      .first(),
  ).toContainText("invalid_coordinates");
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

test("inspect the bridge example, run PySpark and export the report without publishing", async ({
  page,
  request,
}, info) => {
  test.skip(
    process.env.SHERPAI_GEODATA_E2E !== "1",
    "Needs disposable GeoData cluster",
  );
  test.setTimeout(60000);
  const counts = async () =>
    Promise.all(
      ["maps", "observations"].map(
        async (kind) =>
          (await (await request.get("/api/geodata/v1/" + kind)).json()).total,
      ),
    );
  const initial = await counts();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.goto("/tools/geodata-engine");
  await expect(
    page.getByRole("heading", {
      name: "Data Ingestion Pipeline",
      level: 2,
    }),
  ).toBeVisible();
  await expect(page).toHaveTitle(/Data Ingestion Pipeline/);
  const downloadText = async (name: string) => {
    const ready = page.waitForEvent("download");
    await page.getByRole("button", { name, exact: true }).click();
    const file = await ready;
    const path = info.outputPath(file.suggestedFilename());
    await file.saveAs(path);
    return readFile(path, "utf8");
  };
  const raw = await downloadText("Download sample CSV");
  const rows = raw.trimEnd().split("\r\n").slice(1);
  expect(rows).toHaveLength(96);
  expect(new Set(rows).size).toBeLessThan(rows.length);
  expect(rows[0]).toContain(", BRIDGE ,");
  expect(rows[1]).toContain(" 000000000010831 ");
  await expect(page.getByText(/PySpark .* ready/)).toBeVisible();
  const input = page.getByRole("region", { name: "Input map" });
  await expect(input).toContainText("Example · 91 features");
  const canvas = input.getByRole("region", { name: "Input geometry" });
  await expect(canvas).toHaveAttribute("data-overlay-rendered", "true", {
    timeout: 15000,
  });
  await page.getByLabel("Inspect a crossing").selectOption("000000000010830");
  await expect(input).toContainText("I-94 over AA RR");
  const dark = page.getByRole("button", { name: "Switch to dark mode" });
  if (await dark.isVisible()) await dark.click();
  await page.screenshot({
    path: info.outputPath("geodata-input.png"),
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Use bridge example" }).click();
  await expect(page.getByLabel("Source file")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Use my own file" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath("geodata-mobile.png") });
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.getByRole("button", { name: "Validate dataset" }).click();
  const review = page.getByRole("region", { name: "Validation report" });
  await expect(review).toContainText("Review before saving", {
    timeout: 30000,
  });
  await expect(review).toContainText("bridge (82), culvert (9)");
  await expect(review).toContainText("91 clean records ready");
  const correction = page
    .getByRole("table", { name: "CSV cleanup preview" })
    .locator("tbody tr")
    .first();
  await expect(correction.locator("td")).toHaveText([
    "1",
    "feature_type",
    '" BRIDGE "',
    '"bridge"',
  ]);
  await expect(review).toContainText("5 repaired · 5 duplicates removed");
  await expect(review).toContainText("Preview rows · 25 of 91 valid");
  await expect(
    page.getByRole("button", { name: "Save observation" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publish map version" }),
  ).toHaveCount(0);
  const report = JSON.parse(await downloadText("Download quality report"));
  expect(report.quality).toMatchObject({
    input_count: 96,
    valid_count: 91,
    repaired_count: 5,
    duplicate_count: 5,
    error_count: 0,
  });
  expect(report.quality.metrics.profile.feature_types).toEqual({
    bridge: 82,
    culvert: 9,
  });
  expect(report.quality.metrics.metadata).not.toHaveProperty("content");
  const cleaned = await downloadText("Download clean CSV");
  expect(cleaned.trimEnd().split("\r\n")).toHaveLength(92);
  expect(cleaned).toContain(
    "000000000010830,bridge,-83.73074167,42.23712778,I-94,AA RR,39.5",
  );
  expect(cleaned).not.toContain(" BRIDGE ");
  const geo = JSON.parse(await downloadText("Download clean GeoJSON"));
  expect(geo.type).toBe("FeatureCollection");
  expect(geo.features).toEqual(
    inventory.records.map(({ id, kind, at, facility, crosses, lengthM }) => ({
      type: "Feature",
      id,
      geometry: { type: "Point", coordinates: at },
      properties: {
        feature_type: kind,
        facility,
        crosses,
        length_m: String(lengthM),
      },
    })),
  );
  expect(await counts()).toEqual(initial);
  await page.screenshot({ path: info.outputPath("geodata-review.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await review.getByText("Review corrections", { exact: false }).click();
  await expect(
    review.getByRole("table", { name: "Quality findings" }),
  ).toContainText("csv_normalized");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await review.getByRole("button", { name: "Edit import" }).click();
  await page.getByRole("button", { name: "Use my own file" }).click();
  await expect(page.getByLabel("Source file")).toBeVisible();
  await expect(page.getByLabel("Purpose")).toHaveValue("map");
  await expect(page.getByLabel("Dataset ID")).toHaveValue("");
  // The downloaded CSV must work through the ordinary upload path, too.
  await page.getByLabel("Source file").setInputFiles({
    name: "bridges.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(raw),
  });
  await expect(
    page.getByLabel("Trim extra spaces", { exact: false }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Validate dataset" }).click();
  await expect(review).toContainText("91 clean records ready");
  expect(await downloadText("Download clean CSV")).toEqual(cleaned);
  expect(await counts()).toEqual(initial);
});

test("a failed worker check replaces stale readiness and keeps the sample for retry", async ({
  page,
}) => {
  await page.route("**/api/geodata/v1/health", (route) =>
    route.fulfill({
      json: { status: "ready", etl_engine: "pyspark", spark_version: "4.1.2" },
    }),
  );
  await page.route("**/api/geodata/v1/validations", (route) =>
    route.fulfill({
      json: {
        id: "val_failed",
        status: "failed",
        dataset_id: "sample",
        preview: [],
        rows: [],
        geometry_types: [],
        provenance: { source: "Sample" },
        quality: {
          input_count: 96,
          valid_count: 0,
          duplicate_count: 0,
          error_count: 1,
          issues: [
            {
              severity: "error",
              message: "Service unavailable",
              code: "spark_unavailable",
            },
          ],
        },
      },
    }),
  );
  await page.goto("/tools/geodata-engine");
  await expect(page.getByText(/PySpark .* ready/)).toBeVisible();
  await page.getByRole("button", { name: "Use bridge example" }).click();
  await page.getByRole("button", { name: "Validate dataset" }).click();
  await expect(page.getByText("PySpark validation interrupted")).toBeVisible();
  await expect(page.getByText(/PySpark .* ready/)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Download clean|Save observation/ }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Edit import" }).click();
  await expect(
    page.getByRole("button", { name: "Use my own file" }),
  ).toBeVisible();
});

test("readers land on the published map catalog without operator controls", async ({
  page,
}) => {
  test.skip(
    process.env.SHERPAI_GEODATA_E2E !== "1",
    "Needs disposable GeoData cluster",
  );
  await page.context().clearCookies();
  const password = randomUUID();
  const signup = await page.request.post("/api/signup", {
    form: {
      username: "reader_" + randomUUID().slice(0, 8),
      password,
      confirm: password,
    },
    maxRedirects: 0,
  });
  expect(signup.status()).toBe(303);
  await page.goto("/tools/geodata-engine");
  await expect(
    page.getByRole("heading", { name: "Explore published maps" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Map version preview" }),
  ).toBeVisible();
  await expect(page.getByLabel("Source file")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Restore selected as new version" }),
  ).toHaveCount(0);
});
