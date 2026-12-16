import { readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { readRepoDoc } from "../../src/lib/read-repo-doc";
import { guides } from "../../src/lib/site-guides.mjs";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const guide of [
  {
    name: "user",
    width: 1280,
    phrase: "Play here",
    heading: "Gaming Simulation on a local Mac",
    fragment: "gaming-simulation-on-a-local-mac",
  },
  {
    name: "developer",
    width: 375,
    phrase: "npm run docs:check",
    heading: "Verification and maintenance",
    fragment: "verification-and-maintenance",
  },
]) {
  test(`Settings opens the ${guide.name} guide and finds instructions by their text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: guide.width, height: 820 });
    await page.goto("/settings");
    await page
      .getByRole("link", { name: `Read the ${guide.name} guide` })
      .click();
    await expect(page).toHaveURL(`/settings/${guide.name}-guide`);
    const contents = page.getByRole("navigation", { name: "On this page" });
    const article = page.locator(".settings-guide-body");
    await expect(article.getByRole("heading", { level: 1 })).toHaveCount(1);
    const titles = await article
      .locator("h2")
      .evaluateAll((nodes) =>
        nodes.map((node) => [node.textContent, "#" + node.id]),
      );
    expect(titles.length).toBeGreaterThan(1);
    expect(
      await contents
        .locator("a")
        .evaluateAll((links) =>
          links.map((a) => [a.textContent, a.getAttribute("href")]),
        ),
    ).toEqual(titles);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(guide.width);

    const field = contents.getByRole("searchbox", { name: "Find a section" });
    await field.fill("missing-example-987");
    await expect(contents.getByRole("status")).toContainText(
      "No matching sections",
    );
    await field.fill(guide.phrase.toUpperCase());
    const result = contents.locator(`a[href="#${guide.fragment}"]`);
    await expect(result).toContainText(guide.heading);
    await expect(result).toContainText(guide.phrase);
    await result.click();
    await expect(page).toHaveURL(
      `/settings/${guide.name}-guide#${guide.fragment}`,
    );
    await expect(article.locator(":target")).toHaveText(guide.heading);
    await expect(article.locator(":target")).toBeInViewport();
    await field.fill("");
    await expect(contents.getByRole("link")).toHaveCount(titles.length);
    const scan = await new AxeBuilder({ page })
      .include(".settings-page")
      .analyze();
    expect(scan.violations.map(({ id }) => id)).toEqual([]);
  });
}

test("guide search ranks titles first, includes tables and resets between guides", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/settings/user-guide");
  const contents = page.getByRole("navigation", { name: "On this page" });
  const field = contents.getByRole("searchbox");
  await field.fill("Geo-Video");
  await expect(contents.getByRole("link").first()).toHaveText(
    "Geo-Video recordings and exports",
  );
  await expect(contents.locator('a[href="#analysis-tools"]')).toContainText(
    "Geo-Video",
  );
  await page
    .getByRole("navigation", { name: "Documentation" })
    .getByRole("link", { name: "Developer guide" })
    .click();
  await expect(page).toHaveURL("/settings/developer-guide");
  await expect(field).toHaveValue("");
  await expect(
    contents.getByRole("link", { name: "Local setup" }),
  ).toBeVisible();
});

test("the built chat route includes only the current user guide from docs", () => {
  // Validate the files that would ship without making a request to a model.
  const trace = ".next/server/app/api/chat/route.js.nft.json";
  const files: string[] = JSON.parse(readFileSync(trace, "utf8")).files;
  const docs = resolve("../../docs");
  const filename = guides["user-guide"].file;
  const bundled = files
    .map((file) => resolve(dirname(trace), file))
    .filter((file) => file.startsWith(docs + sep));
  expect(bundled).toEqual([resolve(docs, filename)]);
  expect(readRepoDoc(filename)).toBe(readFileSync(bundled[0], "utf8"));
});

test("keyboard help links to both guides and the privacy page links to session settings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/accessibility");
  const article = page.locator(".legal-copy");
  await expect(
    article.getByRole("link", { name: "developer guide" }),
  ).toHaveAttribute("href", "/settings/developer-guide");
  await article.getByRole("link", { name: "user guide" }).press("Enter");
  await expect(page).toHaveURL("/settings/user-guide");
  const contents = page.getByRole("navigation", { name: "On this page" });
  await contents.getByRole("searchbox").fill("handbrake");
  await contents
    .locator('a[href="#gaming-simulation-on-a-local-mac"]')
    .press("Enter");
  await expect(page.locator(".settings-guide-body :target")).toBeFocused();
  await page.goto("/privacy");
  await expect(
    article.getByRole("heading", { name: "Files and connected tools" }),
  ).toBeVisible();
  await article.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL("/settings");
});
