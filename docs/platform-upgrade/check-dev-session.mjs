import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

// Run against npm run dev. Production Playwright coverage does not exercise HMR.
const origin = process.argv[2] || "http://127.0.0.1:3000";
const modules = [
  ["Navigate", null],
  ["RealWorld Simulation", null],
  ["A2 Building Footprints", ["tab", "Review"]],
  ["CV Scan Satellite", ["button", "SAM 3"]],
  ["ThermalPredict AI", ["heading", "Thermal prediction"]],
  ["Traffic GeoAI", ["button", "Tokyo"]],
  ["NDC", ["button", "2022"]],
  ["Explore Map", null],
];
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const documents = [];
const forcedReloads = [];
const errors = [];
const visited = [];
page.on("request", (request) => {
  if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
    documents.push(new URL(request.url()).pathname);
  }
});
page.on("websocket", (socket) => {
  if (!socket.url().includes("/_next/")) return;
  socket.on("framereceived", ({ payload }) => {
    try {
      const message = JSON.parse(String(payload));
      if (message.type === "reloadPage" || message.action === "reloadPage") {
        forcedReloads.push(message.data);
      }
    } catch {
      // Some development socket frames use the binary HMR protocol.
    }
  });
});
page.on("pageerror", (error) => errors.push(error.message));

try {
  await page.goto(new URL("/map", origin).href, {
    waitUntil: "domcontentloaded",
  });
  const canvas = page.locator(".nav-map canvas");
  await canvas.waitFor({ timeout: 60000 });
  await page.evaluate(() => {
    window.verifiedCanvas = document.querySelector(".nav-map canvas");
    window.verifiedHeader = document.querySelector(".instrument-header");
  });
  await delay(11000);
  for (const [name, control] of modules) {
    await page.locator(".instrument-header summary").click();
    await page
      .getByRole("navigation", { name: "Project workspace" })
      .getByRole("link", { name, exact: true })
      .click();
    await page.waitForFunction(
      (label) =>
        document.querySelector(".instrument-title")?.textContent === label,
      name,
    );
    if (control) {
      await page
        .frameLocator("iframe:visible")
        .getByRole(control[0], { name: control[1], exact: true })
        .first()
        .waitFor({ timeout: 30000 });
    } else if (name === "RealWorld Simulation") {
      await page
        .locator('canvas.rw-world[data-ready="true"]')
        .waitFor({ timeout: 60000 });
    } else if (name === "Navigate") {
      await page.getByText("Plan a route", { exact: true }).waitFor();
    } else {
      await canvas.waitFor();
    }
    if (name === "ThermalPredict AI") await delay(11000);
    visited.push(name);
  }
  const retained = await page.evaluate(
    () =>
      window.verifiedCanvas === document.querySelector(".nav-map canvas") &&
      window.verifiedHeader === document.querySelector(".instrument-header"),
  );
  assert.equal(retained, true);
  assert.deepEqual(documents, ["/map"]);
  assert.deepEqual(forcedReloads, []);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify(
      {
        origin,
        visited,
        documents,
        forcedReloads,
        errors,
        retained,
        stableMsPerIdleCheck: 11000,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(JSON.stringify({ visited, documents, forcedReloads, errors }));
  throw error;
} finally {
  await browser.close();
}
