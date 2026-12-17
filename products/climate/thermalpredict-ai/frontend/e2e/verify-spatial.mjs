// Run against the local demo backed by an installed research checkpoint.
import { chromium, expect } from "@playwright/test";
import { resolve } from "node:path";

const [rgb, thermal, url = "http://127.0.0.1:8080/demo"] = process.argv.slice(2);
if (!rgb || !thermal || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw Error("Supply an aligned RGB and grayscale reference pair and a local demo URL.");
}
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 960 } });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(url);
  await page.locator("#file-input").setInputFiles(resolve(rgb));
  await page.locator("#reference-thermal").setInputFiles(resolve(thermal));
  const result = page.waitForResponse(response =>
    response.url().endsWith("/api/predict") && response.request().method() === "POST",
    { timeout: 180000 });
  await page.getByRole("button", { name: "Generate Thermal Prediction" }).click();
  const response = await result;
  expect(response.status()).toBe(200);
  const data = await response.json();
  for (const key of ["psnr", "ssim", "lpips"]) expect(Number.isFinite(data[key])).toBe(true);
  expect(data.raster.temperature_calibration).toBeNull();
  await expect(page.getByRole("heading", { name: "Reference comparison" })).toBeVisible();
  await expect(page.getByAltText("Predicted thermal")).toBeVisible();
  await page.getByRole("button", { name: "8-bit intensity" }).click();
  await expect(page.getByAltText("Predicted relative intensity")).toBeVisible();
  await page.getByRole("button", { name: "Uncertainty" }).click();
  await expect(page.getByAltText("Estimated interval radius")).toBeVisible();
  await page.getByRole("button", { name: "Locate peak" }).click();
  await expect(page.getByText(/Estimated range \d+–\d+/)).toBeVisible();
  for (const name of ["Save color PNG", "Save 8-bit PNG", "Save uncertainty PNG"]) {
    const ready = page.waitForEvent("download");
    await page.getByRole("link", { name }).click();
    expect(await (await ready).failure()).toBeNull();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Clear reference" }).click();
  await expect(page.getByRole("heading", { name: "Reference comparison" })).toHaveCount(0);
  expect(errors).toEqual([]);
  console.log(data.raster, data.psnr, data.ssim, data.lpips);
} finally {
  await browser.close();
}
