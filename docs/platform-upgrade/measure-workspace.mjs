import { performance } from "node:perf_hooks";
import { chromium } from "playwright";

const origin = process.argv[2] || "http://127.0.0.1:3000";
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
const rounds = [];

async function openWorkspace(page, name, target) {
  const started = performance.now();
  await page
    .getByText("Workspaces", { exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await page
    .getByRole("navigation", { name: "Project workspace" })
    .getByRole("link", { name, exact: true })
    .click();
  await page.locator(target).waitFor();
  return Math.round(performance.now() - started);
}

try {
  for (let run = 1; run <= 5; run++) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    await page.goto(new URL("/map", origin).href, {
      waitUntil: "domcontentloaded",
    });
    await page.locator(".nav-map canvas").waitFor();
    const basemap = page.getByRole("combobox", { name: "Basemap" });
    await basemap.selectOption("Dark");
    await page.evaluate(() => {
      window.originalMap = document.querySelector(".nav-map canvas");
      window.originalDocument = document;
    });
    const documents = [];
    page.on("request", (request) => {
      if (
        request.isNavigationRequest() &&
        request.frame() === page.mainFrame()
      ) {
        documents.push(new URL(request.url()).pathname);
      }
    });
    const outwardMs = await openWorkspace(
      page,
      "ThermalPredict AI",
      "iframe:visible",
    );
    const returnMs = await openWorkspace(
      page,
      "Explore Map",
      ".nav-map canvas:visible",
    );
    rounds.push({
      run,
      outwardMs,
      returnMs,
      documents,
      restoredBasemap: await basemap.inputValue(),
      ...(await page.evaluate(() => ({
        sameCanvas:
          window.originalMap === document.querySelector(".nav-map canvas"),
        sameDocument: window.originalDocument === document,
      }))),
    });
    await page.close();
  }
  console.log(JSON.stringify(rounds, null, 2));
} finally {
  await browser.close();
}
