import { chromium } from "@playwright/test";
import { writeFile } from "node:fs/promises";
const [origin, out] = process.argv.slice(2),
  results = [];
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin + "/maps/realworld-simulation");
  const canvas = page.locator(".rw-world[data-ready=true]");
  await canvas.waitFor({ timeout: 45000 });
  await page
    .getByRole("combobox", { name: "Rendering profile" })
    .selectOption("Reality+");
  await page.getByText("Data & performance", { exact: true }).click();
  for (const [city, coordinate] of [
    ["San Francisco", "-122.41942,37.7749"],
    ["Stockholm", "18.0686,59.3293"],
    ["Tokyo", "139.7671,35.6812"],
  ]) {
    const input = page.getByLabel("Find a location", { exact: true });
    await input.fill(coordinate);
    await input.press("Enter");
    await page.getByRole("button", { name: coordinate, exact: true }).click();
    const start = Date.now();
    await page.waitForFunction(
      (coord) =>
        document.querySelector(".rw-world")?.dataset.sceneCenter === coord ||
        document.querySelector(".rw-shell [role=alert]"),
      coordinate,
      { timeout: 35000 },
    );
    results.push(
      await page.evaluate(
        ({ city, coordinate, start }) => {
          const c = document.querySelector(".rw-world");
          return {
            city,
            coordinate,
            loaded: c.dataset.sceneCenter === coordinate,
            elapsedMs: Date.now() - start,
            observations: document.querySelector(".rw-data-count")?.innerText,
            population: document.querySelector(".rw-population-readout")
              ?.innerText,
            data: document
              .querySelector(".rw-credits")
              ?.innerText.match(/OpenFreeMap · [^\n]+/)?.[0],
            error:
              document.querySelector(".rw-shell [role=alert]")?.innerText ??
              null,
          };
        },
        { city, coordinate, start },
      ),
    );
  }
  await writeFile(out, JSON.stringify({ results, errors }, null, 2) + "\n");
} finally {
  await browser.close();
}
