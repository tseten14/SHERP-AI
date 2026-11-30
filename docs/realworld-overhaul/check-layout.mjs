import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import { writeFile } from "node:fs/promises";
const [origin, dir, profile] = process.argv.slice(2);
if (!origin || !dir) throw Error("Pass a local URL and output directory.");
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const results = [];
  for (const width of [1440, 768, 390, 320]) {
    const ctx = await browser.newContext({
      viewport: { width, height: width > 1000 ? 900 : 844 },
      hasTouch: width < 1000,
    });
    const page = await ctx.newPage();
    await page.goto(new URL("/maps/realworld-simulation", origin).href);
    await page
      .locator(".rw-world[data-ready=true]")
      .waitFor({ timeout: 35000 });
    await page.getByRole("button", { name: "Drone", exact: true }).click();
    if (profile) {
      const expand = page.getByRole("button", {
        name: "Show panel",
        exact: true,
      });
      if (await expand.isVisible()) await expand.click();
      await page
        .getByRole("combobox", { name: "Rendering profile", exact: true })
        .selectOption(profile);
      await page.getByRole("button", { name: "Drive", exact: true }).click();
      await page.getByText("Tracking camera", { exact: true }).click();
    }
    const audit = await new AxeBuilder({ page })
      .include(".rw-shell")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    const clipped = await page
      .locator(".rw-top :is(button,a)")
      .evaluateAll((controls) =>
        controls
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width && (r.left < 0 || r.right > innerWidth + 0.5);
          })
          .map((el) => el.textContent.trim()),
      );
    if (profile) {
      const overflow = await page
        .locator(".rw-render-controls select")
        .evaluateAll((items) =>
          items
            .filter((el) => {
              const rect = el.getBoundingClientRect();
              const parent = el.closest(".rw-rail").getBoundingClientRect();
              return rect.left < parent.left || rect.right > parent.right + 0.5;
            })
            .map((el) => el.getAttribute("aria-label") || el.value),
        );
      clipped.push(...overflow);
    }
    results.push({
      width,
      clippedControls: clipped,
      violations: audit.violations.map((v) => ({
        rule: v.id,
        targets: v.nodes.map((n) => n.target),
      })),
    });
    if (width === 390)
      await page.screenshot({
        path: dir + "/phone.jpg",
        type: "jpeg",
        quality: 85,
      });
    await ctx.close();
  }
  await writeFile(
    dir + "/accessibility.json",
    JSON.stringify(results, null, 2) + "\n",
  );
  console.log(results);
  if (results.some((r) => r.clippedControls.length || r.violations.length))
    process.exitCode = 1;
} finally {
  await browser.close();
}
