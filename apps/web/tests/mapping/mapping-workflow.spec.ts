import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";

const geodata = "/api/geodata/v1";
const mapdiff = "/api/mapdiff/v1";
const addedDirectory = process.env.SHERPAI_MAPPING_E2E_ADDED;
const removedDirectory = process.env.SHERPAI_MAPPING_E2E_REMOVED;

type Ingestion = {
  id: string;
  status: string;
  version_id: string | null;
  observation_id: string | null;
};
type Proposal = {
  proposal_id: string;
  feature_id: string;
  change_type: string;
};

async function readCase(directory: string, kind: "added" | "removed") {
  const files = await Promise.all(
    ["map-ingestion.json", "observation-ingestion.json", "expected.json"].map(
      async (name) => JSON.parse(await readFile(join(directory, name), "utf8")),
    ),
  );
  const [map, observation, expected] = files;
  const scenario = `qa_${kind}_${randomUUID().replaceAll("-", "")}`;
  return {
    map: { ...map, dataset_id: scenario, map_id: scenario },
    observation: { ...observation, dataset_id: scenario },
    featureIds: expected[kind] as string[],
  };
}

async function ingest(request: APIRequestContext, data: object) {
  const response = await request.post(`${geodata}/ingestions`, { data });
  await expect(response).toBeOK();
  const item = (await response.json()) as Ingestion;
  expect(item.status).toBe("completed");
  return item;
}

test.describe("mapping services and review", () => {
  test.skip(
    !addedDirectory || !removedDirectory,
    "Requires running mapping services and both official TbV oracle fixtures.",
  );

  test("uploads and filters a real GeoData map from a phone layout", async ({
    page,
  }, testInfo) => {
    const fixture = await readCase(addedDirectory!, "added");
    const expectedCount = JSON.parse(fixture.map.content).features.length;
    await page.setViewportSize({ width: 390, height: 844 });
    const health = await page.request.get(`${geodata}/health`);
    await expect(health).toBeOK();
    expect(await health.json()).toMatchObject({
      status: "ready",
      etl_engine: "pyspark",
    });
    await page.goto("/tools/geodata-engine");
    const ingestForm = page.getByRole("region", { name: "Ingestion pipeline" });
    await ingestForm.getByLabel("Dataset ID").fill(fixture.map.dataset_id);
    await ingestForm
      .getByLabel("Map ID", { exact: true })
      .fill(fixture.map.map_id);
    await ingestForm.getByText("Source metadata", { exact: true }).click();
    await ingestForm
      .getByLabel("Source name")
      .fill(fixture.map.provenance.source);
    await ingestForm.getByText("Advanced options", { exact: true }).click();
    await ingestForm
      .getByLabel("License", { exact: true })
      .fill(fixture.map.provenance.license);
    await ingestForm
      .getByLabel("Declared coverage")
      .fill(fixture.map.coverage.join(","));
    await ingestForm.getByLabel("Source file").setInputFiles({
      name: "tbv-oracle-context.geojson",
      mimeType: "application/geo+json",
      buffer: Buffer.from(fixture.map.content),
    });
    const upload = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith("/confirm"),
    );
    await ingestForm.getByRole("button", { name: "Validate dataset" }).click();
    await expect(
      page.getByRole("button", { name: "Processing", exact: true }),
    ).toHaveAttribute("aria-current", "step");
    await ingestForm
      .getByRole("button", { name: "Publish map version" })
      .click();
    const ingested = await upload;
    expect(ingested.ok()).toBe(true);
    const item = (await ingested.json()) as Ingestion;
    expect(item.status).toBe("completed");
    expect(item.version_id).toBeTruthy();
    await expect(
      page.getByRole("button", { name: "Results", exact: true }),
    ).toHaveAttribute("aria-current", "step");
    const saving = page.waitForEvent("download");
    await ingestForm.getByRole("button", { name: "Download GeoJSON" }).click();
    const file = await saving;
    const downloaded = JSON.parse(await readFile((await file.path())!, "utf8"));
    expect(downloaded.type).toBe("FeatureCollection");
    expect(downloaded.features).toHaveLength(expectedCount);

    await page.getByText("Published maps and history", { exact: true }).click();
    const preview = page.getByRole("region", { name: "Map version preview" });
    await preview
      .getByRole("combobox", { name: "Map", exact: true })
      .selectOption(fixture.map.map_id);
    await expect(
      preview.getByRole("combobox", { name: "Version" }),
    ).toHaveValue(item.version_id!);
    await expect(
      preview.getByText(`${expectedCount} features shown`, { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Dataset catalog" }),
    ).toContainText(fixture.map.dataset_id);
    await expect(
      page.getByRole("region", { name: "Map version history" }),
    ).toContainText("ingestion");
    await preview.getByLabel("Spatial filter").fill("0,0,1,1");
    await preview.getByRole("button", { name: "Apply bounds" }).click();
    await expect(
      preview.getByText("Showing 0 of 0 features in bounds."),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("geodata-phone.png"),
      fullPage: true,
    });
  });

  test("ingests a crosswalk addition, reviews it in MapDiff, and loads the published snapshot in Driving Simulation", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    const fixture = await readCase(addedDirectory!, "added");
    const request = page.request;
    const original = await ingest(request, fixture.map);
    const observation = await ingest(request, fixture.observation);
    expect(original.version_id).toBeTruthy();
    expect(observation.observation_id).toBeTruthy();
    const mapPath = `${geodata}/maps/${fixture.map.map_id}`;

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/tools/mapdiff-ai");
    await page.getByRole("button", { name: "Compare maps" }).click();
    await page
      .getByRole("combobox", { name: "Map", exact: true })
      .selectOption(fixture.map.map_id);
    await page
      .getByRole("combobox", { name: "Observation", exact: true })
      .selectOption(observation.observation_id!);
    const predict = page.waitForResponse(
      (response) => new URL(response.url()).pathname === `${mapdiff}/predict`,
    );
    await page.getByRole("button", { name: "Run comparison" }).click();
    const prediction = await predict;
    expect(prediction.ok()).toBe(true);
    const { proposals } = (await prediction.json()) as {
      proposals: Proposal[];
    };
    expect(proposals.map((item) => item.feature_id).sort()).toEqual(
      [...fixture.featureIds].sort(),
    );
    expect(proposals.every((item) => item.change_type === "added")).toBe(true);
    const proposalId = proposals[0].proposal_id;
    const pendingHead = await request.get(`${mapPath}/snapshot`);
    expect((await pendingHead.json()).version_id).toBe(original.version_id);

    const layers = page.getByRole("group", { name: "Map layers" });
    for (const layer of [
      "Original map",
      "Observation",
      "Detected changes",
      "Combined",
    ]) {
      const button = layers.getByRole("button", { name: layer, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
    }
    const proposed = page.getByRole("region", { name: "Change proposals" });
    await proposed.getByRole("button", { name: /added.*crosswalk/i }).click();
    const comparison = page.getByRole("region", {
      name: "Comparison of original map, observation, and changes",
    });
    await expect(comparison).toHaveAttribute("data-overlay-rendered", "true", {
      timeout: 15_000,
    });
    await page.screenshot({
      path: testInfo.outputPath("mapdiff-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.setViewportSize({ width: 1440, height: 1000 });
    const review = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
        `${geodata}/proposals/${proposalId}/review`,
    );
    await page.getByRole("button", { name: "Accept and publish" }).click();
    const approved = await review;
    expect(approved.ok()).toBe(true);
    const { version_id: successor } = (await approved.json()) as {
      version_id: string;
    };
    expect(successor).toBeTruthy();
    expect(successor).not.toBe(original.version_id);
    const snapshot = await request.get(`${mapPath}/snapshot`);
    await expect(snapshot).toBeOK();
    const published = await snapshot.json();
    expect(published.version_id).toBe(successor);
    const expectedFeature = JSON.parse(
      fixture.observation.content,
    ).features.find(
      (feature: { id: string }) => feature.id === fixture.featureIds[0],
    );
    const publishedFeature = published.features.find(
      (feature: { id: string }) => feature.id === fixture.featureIds[0],
    );
    expect(publishedFeature?.geometry).toEqual(expectedFeature.geometry);
    const archived = await request.get(
      `${mapPath}/snapshot?version_id=${original.version_id}`,
    );
    await expect(archived).toBeOK();
    expect(
      (await archived.json()).features.map(
        (feature: { id: string }) => feature.id,
      ),
    ).not.toContain(fixture.featureIds[0]);

    await page
      .getByRole("link", { name: "Open in Driving Simulation" })
      .click();
    await expect(page).toHaveURL(/\/maps\/realworld-simulation\?geodataMap=/);
    const overlay = page.getByRole("region", { name: "GeoData map overlay" });
    await expect(overlay.getByRole("status")).toHaveText(
      `GeoData overlay · ${published.features.length} features`,
      { timeout: 45_000 },
    );
    await expect(
      page.getByLabel("Roads, GeoData overlay, and your current position"),
    ).toHaveAttribute("data-geodata-version", successor);
    await expect(
      page.getByRole("combobox", { name: "Player vehicle" }),
    ).toBeEnabled();
    await page.screenshot({
      path: testInfo.outputPath("driving-approved.png"),
    });
  });

  test("renders MapDiff changes when the external basemap is unavailable", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    const fixture = await readCase(addedDirectory!, "added");
    await ingest(page.request, fixture.map);
    const observation = await ingest(page.request, fixture.observation);
    await page.route("https://tiles.openfreemap.org/**", (route) =>
      route.abort(),
    );
    await page.goto("/tools/mapdiff-ai");
    await page.getByRole("button", { name: "Compare maps" }).click();
    await page
      .getByRole("combobox", { name: "Map", exact: true })
      .selectOption(fixture.map.map_id);
    await page
      .getByRole("combobox", { name: "Observation", exact: true })
      .selectOption(observation.observation_id!);
    await page.getByRole("button", { name: "Run comparison" }).click();
    const proposals = page.getByRole("region", { name: "Change proposals" });
    await proposals.getByRole("button", { name: /added.*crosswalk/i }).click();
    await page
      .getByRole("button", { name: "Detected changes", exact: true })
      .click();
    const comparison = page.getByRole("region", {
      name: "Comparison of original map, observation, and changes",
    });
    await expect(comparison).toHaveAttribute("data-overlay-rendered", "true", {
      timeout: 15_000,
    });
    await expect(async () => {
      const screenshot = await comparison.screenshot();
      const addedPixels = await page.evaluate(async (encoded) => {
        const image = new Image();
        image.src = `data:image/png;base64,${encoded}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, image.width, image.height);
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          // Match the added-crosswalk paint, including antialiased edges.
          if (
            data[i] < 40 &&
            data[i + 1] >= 100 &&
            data[i + 1] < 165 &&
            data[i + 2] >= 73 &&
            data[i + 2] < 135
          )
            count++;
        }
        return count;
      }, screenshot.toString("base64"));
      expect(addedPixels).toBeGreaterThan(25);
    }).toPass({ timeout: 15_000 });
    await comparison.screenshot({
      path: testInfo.outputPath("mapdiff-offline-overlay.png"),
    });
  });

  test("deduplicates concurrent ingestion and review and rejects stale publication", async ({
    request,
  }) => {
    const fixture = await readCase(removedDirectory!, "removed");
    const [first, duplicate] = await Promise.all([
      ingest(request, fixture.map),
      ingest(request, fixture.map),
    ]);
    expect(duplicate.id).toBe(first.id);
    expect(duplicate.version_id).toBe(first.version_id);
    const observation = await ingest(request, fixture.observation);
    const mapPath = `${geodata}/maps/${fixture.map.map_id}`;
    const prediction = await request.post(`${mapdiff}/predict`, {
      data: {
        map_id: fixture.map.map_id,
        version_id: first.version_id,
        observation_id: observation.observation_id,
      },
    });
    await expect(prediction).toBeOK();
    const { proposals } = (await prediction.json()) as {
      proposals: Proposal[];
    };
    expect(proposals.map((item) => item.feature_id).sort()).toEqual(
      [...fixture.featureIds].sort(),
    );
    expect(proposals.every((item) => item.change_type === "removed")).toBe(
      true,
    );
    const [candidate, staleCandidate] = proposals;
    const review = (proposal: Proposal, decision: string) =>
      request.post(`${geodata}/proposals/${proposal.proposal_id}/review`, {
        data: { decision },
      });
    const flagged = await review(candidate, "flagged");
    await expect(flagged).toBeOK();
    expect((await flagged.json()).version_id).toBeNull();
    const headBefore = await request.get(`${mapPath}/snapshot`);
    expect((await headBefore.json()).version_id).toBe(first.version_id);

    const accepted = await Promise.all([
      review(candidate, "accepted"),
      review(candidate, "accepted"),
    ]);
    for (const response of accepted) await expect(response).toBeOK();
    const [newHead, retriedHead] = await Promise.all(
      accepted.map((response) => response.json()),
    );
    expect(newHead.version_id).toBeTruthy();
    expect(retriedHead.version_id).toBe(newHead.version_id);
    expect((await review(staleCandidate, "accepted")).status()).toBe(409);
    const rejected = await review(staleCandidate, "rejected");
    await expect(rejected).toBeOK();
    expect((await rejected.json()).version_id).toBeNull();

    const versions = await request.get(`${mapPath}/versions`);
    await expect(versions).toBeOK();
    const history = await versions.json();
    expect(history.items).toHaveLength(2);
    expect(history.items[0].parent_version_id).toBe(first.version_id);
    const snapshot = await request.get(`${mapPath}/snapshot`);
    const published = await snapshot.json();
    expect(published.version_id).toBe(newHead.version_id);
    const featureIds = published.features.map(
      (feature: { id: string }) => feature.id,
    );
    expect(featureIds).not.toContain(candidate.feature_id);
    expect(featureIds).toContain(staleCandidate.feature_id);

    const query = new URLSearchParams({
      map_id: fixture.map.map_id,
      limit: "1",
    });
    const inside = await request.get(
      `${geodata}/features?${query}&bbox=${fixture.map.coverage.join(",")}`,
    );
    await expect(inside).toBeOK();
    expect((await inside.json()).items).toHaveLength(1);
    const outside = await request.get(
      `${geodata}/features?${query}&bbox=0,0,1,1`,
    );
    await expect(outside).toBeOK();
    expect((await outside.json()).items).toHaveLength(0);
    expect(
      (await request.get(`${geodata}/features?${query}&bbox=1,1,0,0`)).status(),
    ).toBe(422);
  });

  test("rejects malformed, oversized and unknown mapping requests", async ({
    request,
  }) => {
    const malformed = await request.post(`${geodata}/ingestions`, {
      headers: { "Content-Type": "application/json" },
      data: "{",
    });
    expect(malformed.status()).toBe(422);
    const oversized = await request.post(`${geodata}/ingestions`, {
      headers: { "Content-Type": "application/json" },
      data: JSON.stringify("x".repeat(8 * 1024 * 1024)),
    });
    expect(oversized.status()).toBe(413);
    expect(
      (await request.get(`${geodata}/maps/missing_qa_map/snapshot`)).status(),
    ).toBe(404);
    expect((await request.get(`${geodata}/datasets?limit=501`)).status()).toBe(
      422,
    );
    expect(
      (await request.post(`${mapdiff}/predict`, { data: {} })).status(),
    ).toBe(422);
  });
});
