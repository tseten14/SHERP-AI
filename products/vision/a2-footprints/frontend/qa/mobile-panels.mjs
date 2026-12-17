// Run after npm run build, with the repository's Playwright Chromium installed.
import { chromium, expect } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { preview } from "vite";

const server = await preview({
  root: fileURLToPath(new URL("..", import.meta.url)),
  configFile: false,
  preview: { host: "127.0.0.1", port: 0 },
});
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
let browser;
try {
  browser = await chromium.launch({ headless: true });
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
    [768, 1024],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: true,
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(5000);
    // The offline banner must also leave the controls tappable.
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith("/api/"))
        return route.fulfill({ status: 503 });
      return route.continue();
    });
    await page.goto(origin);
    const tools = page.getByRole("button", { name: "Show tools panel" });
    const agent = page.getByRole("button", { name: "Show AI agent panel" });
    await expect(page.getByText(/Review service offline/)).toBeVisible();
    await tools.tap();
    // Hit test after the sheet covers the map, not mid-transition.
    await expect(page.getByRole("complementary", { name: "Tools" })).toHaveCSS(
      "opacity",
      "1",
    );
    await expect(tools).toHaveCount(0);
    await agent.tap();
    await expect(page.locator(".agent-panel")).toHaveCSS("opacity", "1");
    await expect(agent).toHaveCount(0);
    await tools.tap();
    await expect(agent).toBeVisible();
    await page.close();
    console.log(`Panel switching passed at ${width} × ${height}`);
  }
} finally {
  await browser?.close();
  await server.close();
}
