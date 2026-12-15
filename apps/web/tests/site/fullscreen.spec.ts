import { expect, test } from "@playwright/test";

test("website fullscreen covers the document and can be exited from the header", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Enter website fullscreen" })
    .press("Enter");
  const exit = page.getByRole("button", { name: "Exit website fullscreen" });
  await expect(exit).toBeVisible();
  expect(
    await page.evaluate(
      () => document.fullscreenElement === document.documentElement,
    ),
  ).toBe(true);

  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page).toHaveURL("/settings");
  await expect(exit).toBeVisible();
  await exit.click();
  await expect(
    page.getByRole("button", { name: "Enter website fullscreen" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
});

test("website fullscreen fits beside workspace controls on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/tools/geodata-engine");
  const header = page.locator(".instrument-header");
  const enter = header.getByRole("button", {
    name: "Enter website fullscreen",
  });
  await expect(enter).toBeInViewport({ ratio: 1 });
  expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  const title = header.locator(".instrument-title");
  await expect(title).toBeVisible();
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );

  await enter.click();
  await expect(
    header.getByRole("button", { name: "Exit website fullscreen" }),
  ).toBeVisible();
  await page.evaluate(() => document.exitFullscreen());
  await expect(enter).toBeVisible();
});
