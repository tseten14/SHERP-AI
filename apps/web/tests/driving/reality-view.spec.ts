import { chooseSceneRadius } from "../fixtures/scene-radius";
import { test, expect, type Page } from "@playwright/test";

async function showAerialImagery(page: Page) {
  await page.getByText("Layers & graphics", { exact: true }).click();
  await page
    .getByRole("checkbox", { name: "2024 aerial imagery · central Ann Arbor" })
    .check();
}

test("Reality View layers historic survey data over the same drive and can hide every map overlay", async ({
  page,
}) => {
  // Includes two navigations, three profile changes and imagery decoding.
  // Leave the individual asset and scene deadlines intact on software WebGL.
  test.setTimeout(process.env.CI ? 210_000 : 130_000);
  await page.setViewportSize({ width: 960, height: 660 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /THREE|WebGL|GLSL/.test(m.text()))
      errors.push(m.text());
  });
  await page.goto("/maps/realworld-simulation");
  await chooseSceneRadius(page, 250);
  const canvas = page.locator(".rw-world[data-ready=true]");
  await canvas.waitFor({ timeout: 35000 });
  const coordinate = await canvas.getAttribute("data-scene-center");
  const profile = page.getByRole("combobox", {
    name: "Rendering profile",
    exact: true,
  });
  await profile.selectOption("Reality View");
  await showAerialImagery(page);
  await expect(canvas).toHaveAttribute("data-capture-image", "ready", {
    timeout: 25000,
  });
  await expect
    .poll(
      async () => Number(await canvas.getAttribute("data-capture-points")),
      { timeout: 25000 },
    )
    .toBeGreaterThan(0);
  const overlay = page.getByLabel("Show viewport overlays");
  await overlay.uncheck();
  await expect(page.locator(".rw-right")).toHaveCount(0);
  await expect(
    page.getByLabel("Simulated perception", { exact: true }),
  ).toBeDisabled();
  await page.getByText("Tracking camera", { exact: true }).click();
  await page.getByLabel("Camera height", { exact: true }).fill("6");
  await page.getByLabel("Viewing angle", { exact: true }).fill("24");
  await overlay.check();
  await expect(page.locator(".rw-right")).toBeVisible();
  await profile.selectOption("Low");
  await expect(canvas).toHaveAttribute("data-scene-center", coordinate!);
  await page.reload();
  await chooseSceneRadius(page, 250);
  await expect(profile).toHaveValue("Low");
  expect(errors).toEqual([]);
});

test("a missing aerial capture keeps the viewport drivable", async ({
  page,
}) => {
  test.setTimeout(100_000);
  await page.setViewportSize({ width: 960, height: 660 });
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Low");
  });
  await page.route("**/capture/naip-2024.webp", (r) => r.abort());
  await page.goto("/maps/realworld-simulation");
  await chooseSceneRadius(page, 250);
  const canvas = page.locator(".rw-world[data-ready=true]");
  await canvas.waitFor({ timeout: 35000 });
  await page
    .getByRole("combobox", { name: "Rendering profile", exact: true })
    .selectOption("Reality View");
  await showAerialImagery(page);
  await expect(canvas).toHaveAttribute("data-capture-image", "unavailable", {
    timeout: 15000,
  });
  await expect(
    page.getByRole("combobox", { name: "Player vehicle" }),
  ).toBeEnabled();
  await expect(page.locator(".rw-shell [role=alert]")).toHaveCount(0);
});
