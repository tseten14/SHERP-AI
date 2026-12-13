import { expect, type Page } from "@playwright/test";

export async function chooseSceneRadius(page: Page, radius: 250 | 500) {
  const canvas = page.locator("canvas.rw-world");
  await expect(canvas).toHaveAttribute("data-engine", /^three\.js/, {
    timeout: 30_000,
  });
  const showPanel = page.getByRole("button", {
    name: "Show panel",
    exact: true,
  });
  if (await showPanel.isVisible()) await showPanel.click();
  await page.getByLabel("Scene radius").selectOption(String(radius));
  await expect(canvas).toHaveAttribute("data-scene-radius", String(radius), {
    timeout: 30_000,
  });
}
