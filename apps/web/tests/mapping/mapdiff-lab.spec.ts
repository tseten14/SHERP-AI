import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import {
  classifySample,
  report,
  samples,
} from "../../src/features/mapping/mapdiff-model";

test("the lab scores the published vectors with both sets of weights", () => {
  // PyTorch softmax for the 0.80 m crosswalk translation.
  const current = classifySample("crosswalk", "both", 16);
  expect(current.base.scores[3]).toBeCloseTo(0.049, 3);
  expect(current.tuned.scores[3]).toBeCloseTo(0.965, 3);
  for (const kind of ["lane_boundary", "crosswalk"] as const) {
    for (const [position] of samples[kind].both.entries()) {
      const pair = classifySample(kind, "both", position);
      for (const prediction of [pair.base, pair.tuned]) {
        expect(prediction.scores.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 8);
      }
    }
    expect(classifySample(kind, "map", 0).tuned.label).toBe("removed");
    expect(classifySample(kind, "survey", 0).tuned.label).toBe("added");
  }
});

test("inspect predictions and training without a connected mapping service", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route(/\/api\/(mapdiff|geodata)\/v1\//, async (route) => {
    requests.push(route.request().url());
    await route.fulfill({
      status: 503,
      json: { detail: "Service unavailable" },
    });
  });
  await page.goto("/tools/mapdiff-ai");
  const lab = page.getByRole("region", { name: "Interactive model lab" });
  const verdict = lab.getByRole("status");
  const slider = lab.getByRole("slider", { name: "Survey shift" });
  await expect(verdict).toContainText("modified");
  await slider.press("Home");
  await expect(verdict).toContainText("unchanged");
  await lab.getByLabel("Feature type").selectOption("lane_boundary");
  await slider.press("End");
  await expect(verdict).toContainText("modified");
  await lab.getByRole("button", { name: "Map only" }).click();
  await expect(slider).toBeDisabled();
  await expect(verdict).toContainText("removed");
  await lab.getByRole("button", { name: "Survey only" }).click();
  await expect(verdict).toContainText("added");
  await lab.getByRole("button", { name: "Reset sample" }).click();
  await expect(slider).toHaveValue("16");
  await expect(lab.getByLabel("Feature type")).toHaveValue("crosswalk");
  await expect(
    lab.getByRole("link", { name: /training notebook/ }),
  ).toHaveAttribute("href", /MapDiff_AI\.ipynb$/);
  await page.setViewportSize({ width: 320, height: 740 });
  const fits = () =>
    page
      .locator(".mapping-workspace")
      .evaluate((n) => n.scrollWidth <= n.clientWidth);
  expect(await fits()).toBe(true);
  await page.getByRole("button", { name: "Training & results" }).click();
  const results = page.getByRole("region", { name: "Training results" });
  await results.getByLabel("Fine-tuning epoch").press("Home");
  await expect(results.getByText("Epoch 0", { exact: true })).toBeVisible();
  await expect(
    results.getByRole("table", { name: "Held-out accuracy" }),
  ).toContainText("99.94%");
  expect(await fits()).toBe(true);
  const download = page.waitForEvent("download");
  await results.getByRole("button", { name: "Download results" }).click();
  // Bundling JSON can round the final binary digit of a float. Compare
  // every field, preserving exact counts, version strings and digests.
  const normalized = (value: unknown) =>
    JSON.parse(
      JSON.stringify(value, (_, v) =>
        typeof v === "number" ? Number(v.toPrecision(12)) : v,
      ),
    );
  const saved = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  expect(normalized(saved)).toEqual(normalized(report));
  await page.getByRole("button", { name: "Model lab" }).click();
  await slider.press("Home");
  await page.getByRole("button", { name: "Training & results" }).click();
  await expect(results.getByText("Epoch 0", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Model lab" }).click();
  await expect(slider).toHaveValue("0");
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "Compare maps" }).click();
  await expect(
    page.getByRole("button", { name: "Retry loading data" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Model lab" }).click();
  await expect(verdict).toContainText("modified");
});
