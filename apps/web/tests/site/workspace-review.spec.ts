import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { propertyIndex } from "../../src/features/real-estate/filters";
import type { Property } from "../../src/features/real-estate/model";

test("property lookup prefers exact IDs and refuses ambiguous parcel choices", () => {
  const lookup = propertyIndex([
    { id: "a-1", parcelId: "001", address: "1 South" },
    { id: "a-2", parcelId: "001", address: "2 South" },
    { id: "a-3", parcelId: "002", address: "3 South" },
    { id: "a-4", parcelId: "002", address: null },
  ] as Property[]);
  expect(lookup("a-1", "001")?.id).toBe("a-1");
  expect(lookup("p-1", "001")).toBeUndefined();
  expect(lookup("p-2", "002")?.id).toBe("a-3");
});

test("property filters are reversible without losing the sort or keyboard focus", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname === "/api/real-estate/properties" &&
      url.searchParams.has("bounds")
    )
      requests.push(url.search);
  });
  await page.goto("/maps/real-estate");
  await expect(page.locator(".re-workspace")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 30000 },
  );
  await expect(page.locator(".re-record-list")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  expect(requests).toHaveLength(1);
  await page
    .getByRole("combobox", { name: "Sort", exact: true })
    .selectOption("area");
  const filters = page.getByText("Filters", { exact: true });
  await filters.press("Enter");
  const field = page.getByLabel("Minimum lot sq ft");
  await field.fill("1000");
  await field.press("Escape");
  await expect(filters).toBeFocused();
  await expect(field).toBeHidden();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(
    page.getByRole("combobox", { name: "Sort", exact: true }),
  ).toHaveValue("area");
  await expect(field).toHaveValue("");
});

const shape = { type: "Point", coordinates: [-83.743, 42.281] };
const feature = {
  id: "01",
  feature_type: "bridge",
  geometry: shape,
  properties: {},
};
const provenance = { source: "Test geometry" };
const pageOf = (items: unknown[]) => ({
  items,
  total: items.length,
  limit: 12,
  offset: 0,
});

test("the source overlay is opt-in and input stage never shows processed geometry", async ({
  page,
}) => {
  await page.route("**/api/geodata/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/validations"))
      return route.fulfill({
        json: {
          id: "validation",
          dataset_id: "survey",
          map_id: "survey",
          status: "ready",
          quality: {
            input_count: 1,
            valid_count: 1,
            duplicate_count: 0,
            issues: [],
          },
          preview: [feature],
          rows: [1],
          geometry_types: ["Point"],
          provenance,
        },
      });
    return route.fulfill({
      json: path.endsWith("/health") ? { status: "ready" } : pageOf([]),
    });
  });
  await page.goto("/tools/geodata-engine");
  await expect(page.getByLabel("Source file")).toBeEnabled();
  await page.getByLabel("Source file").setInputFiles({
    name: "survey.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "id,feature_type,longitude,latitude\n01,bridge,-83.74,42.28",
    ),
  });
  const input = page.getByRole("region", { name: "Input map" });
  await expect(input.getByRole("status")).toHaveText("1 feature");
  await expect(input).toContainText("survey.csv");
  await page.getByRole("button", { name: "Validate dataset" }).click();
  const overlay = page.getByLabel("Overlay input");
  await expect(overlay).not.toBeChecked();
  await overlay.check();
  await expect(page.locator(".mapping-legend")).toContainText("Processing");
  await page.getByRole("button", { name: "Input", exact: true }).click();
  await expect(overlay).toHaveCount(0);
  await expect(page.locator(".mapping-legend")).toHaveCount(0);
});

test("MapDiff reviews and exports the selected page subset with geometry and provenance", async ({
  page,
}) => {
  const pair = { map_id: "m", map_version_id: "v", observation_id: "survey" };
  const data = {
    ...pair,
    version_id: "v",
    provenance,
    source: "Test",
    features: [feature],
    coverage: null,
  };
  const changes = ["added", "removed"].map((change_type, index) => ({
    ...pair,
    change_type,
    feature_type: "bridge",
    geometry: shape,
    evidence: {},
    proposal_id: "proposal-" + index,
    feature_id: "0" + index,
    model_version: "qa",
    review_status: "pending_review",
    confidence: 0.9,
  }));
  await page.route("**/api/mapdiff/v1/**", (route) =>
    route.fulfill({ json: { items: [], model_version: "qa", splits: {} } }),
  );
  await page.route("**/api/geodata/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json: path.endsWith("/proposals")
        ? pageOf(changes)
        : path.endsWith("/maps") || path.endsWith("/observations")
          ? pageOf([data])
          : data,
    });
  });
  await page.goto("/tools/mapdiff-ai");
  await page.getByRole("button", { name: "Compare maps" }).click();
  const next = page.getByRole("button", { name: "Next proposal" });
  await expect(next).toBeVisible();
  const layers = page.getByRole("group", { name: "Map layers" });
  await layers.getByRole("button", { name: "Combined" }).press("ArrowRight");
  await expect(
    layers.getByRole("button", { name: "Original map" }),
  ).toHaveAttribute("aria-pressed", "true");
  await next.click();
  const evidence = page.getByRole("region", { name: "Proposal evidence" });
  await expect(evidence).toContainText("added bridge");
  await next.click();
  await expect(evidence).toContainText("removed bridge");
  await page
    .getByRole("combobox", { name: "This page", exact: true })
    .selectOption("added");
  await expect(next).toBeEnabled();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export visible GeoJSON (1)" })
    .click();
  const output = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  expect(output.features).toHaveLength(1);
  expect(output.features[0]).toMatchObject({
    id: "proposal-0",
    geometry: shape,
    properties: {
      ...pair,
      change_type: "added",
      review_status: "pending_review",
    },
  });
});
