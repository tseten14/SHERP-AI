import { test, expect } from "@playwright/test";

test("Reality View layers historic survey data over the same drive and can hide every map overlay", async ({
  page,
}) => {
  test.setTimeout(85000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /THREE|WebGL|GLSL/.test(m.text()))
      errors.push(m.text());
  });
  await page.goto("/maps/realworld-simulation");
  const canvas = page.locator(".rw-world[data-ready=true]");
  await canvas.waitFor({ timeout: 35000 });
  await page.getByRole("button", { name: "Drive", exact: true }).click();
  const coordinate = await canvas.getAttribute("data-scene-center");
  const profile = page.getByRole("combobox", {
    name: "Rendering profile",
    exact: true,
  });
  await profile.selectOption("Reality View");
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
  await expect(
    page.getByRole("button", { name: "Drive", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(profile).toHaveValue("Low");
  expect(errors).toEqual([]);
});

test("a missing aerial capture keeps the viewport drivable", async ({
  page,
}) => {
  await page.route("**/capture/naip.webp", (r) => r.abort());
  await page.goto("/maps/realworld-simulation");
  const canvas = page.locator(".rw-world[data-ready=true]");
  await canvas.waitFor({ timeout: 35000 });
  await page
    .getByRole("combobox", { name: "Rendering profile", exact: true })
    .selectOption("Reality View");
  await expect(canvas).toHaveAttribute("data-capture-image", "unavailable", {
    timeout: 15000,
  });
  await page.getByRole("button", { name: "Drive", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Drive", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".rw-shell [role=alert]")).toHaveCount(0);
});
