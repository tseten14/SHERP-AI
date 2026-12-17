/** Exercises slow-network independence, filter history and keyboard target selection in a real browser. */
import { expect, test } from "@playwright/test";
import { seedUgandaSession } from "./helpers";

test("sector selection, reload and Back restore the matching target", async ({ page }) => {
  const crashes: string[] = [];
  page.on("pageerror", (error) => crashes.push(error.message));
  await seedUgandaSession(page, "Admin");
  await page.goto("/dashboard?sector=afolu&target=t1");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Select target t1:/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("combobox", { name: "Select sector" }).click();
  await page.getByRole("option", { name: /^Energy/ }).click();
  await expect(page).toHaveURL(/\/dashboard\?sector=energy$/);
  await expect(page.getByRole("button", { name: /^Select target t1:/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Select sector" })).toContainText("Energy");
  const target = page.getByRole("button", { name: /^Select target t3:/ });
  await target.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(target).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/target=t3/);
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard\?sector=energy$/);
  await expect(page.getByRole("button", { name: /^Select target t3:/ })).toHaveAttribute("aria-pressed", "false");
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Select target t1:/ })).toHaveAttribute("aria-pressed", "true");
  expect(crashes).toEqual([]);
});

test("indicator evidence loads while Climate TRACE is still pending", async ({ page }) => {
  await seedUgandaSession(page, "Admin");
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  let completed = false;
  await page.route("**/api/v1/emissions/dashboard**", async (route) => {
    await blocked;
    completed = true;
    await route.fulfill({ status: 503, json: { error: "test_slow_upstream" } });
  });
  try {
    const indicator = page.waitForResponse((r) => r.url().includes("/indicators/panel") && r.status() === 200, { timeout: 10_000 });
    await page.goto("/dashboard?sector=afolu&target=t9");
    const response = await indicator;
    expect(new URL(response.url()).searchParams.get("to")).toBe("2025");
    await expect(page.getByText("Latest reported", { exact: false }).first()).toBeVisible();
    await expect(page.locator(".recharts-bar-rectangle").first()).toBeVisible();
    expect(completed).toBe(false);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.locator("[data-target-row=t9]").getByRole("progressbar")).toHaveAttribute("data-progress-available", "true");
    await expect(page.getByRole("button", { name: /^Select target t9:/ })).toHaveAttribute("aria-pressed", "true");
    const animations = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity).length);
    expect(animations).toBe(0);
    await page.screenshot({ path: "test-results/dashboard-independent-indicators.png", fullPage: true });
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
});

test("all eleven dashboard targets are selectable, including the national target", async ({ page }) => {
  await seedUgandaSession(page, "Admin");
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: /^Select target t\d+:/ })).toHaveCount(11);
  const national = page.getByRole("button", { name: /^Select target t0:/ });
  await national.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(national).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/target=t0/);
});

test("the phone tools menu includes a working theme control", async ({ page }) => {
  await seedUgandaSession(page, "Admin");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Open all tools" }).click();
  const toggle = page.getByRole("dialog").getByRole("button", { name: "Switch to dark mode" });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});


test("dashboard keeps three simple columns and reveals evidence on demand", async ({ page }) => {
  await seedUgandaSession(page, "Admin");
  await page.goto("/dashboard");
  const board = page.getByRole("region", { name: "Targets, evidence and progress" });
  for (const name of ["Targets", "Evidence", "Progress"]) {
    await expect(board.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  await expect(board.locator("[data-target-row]")).toHaveCount(11);
  await expect(board.getByRole("button", { name: /^View source:/ })).toHaveCount(4);
  await expect(board).not.toContainText("MtCO₂e");
  await expect(page.getByRole("button", { name: "Data coverage & methodology" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Select target t2:/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("progressbar")).toHaveCount(0);
  await expect(page.getByRole("dialog").getByText("Sources and details")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "View source: UN statistics" }).click();
  await expect(page.getByRole("dialog", { name: "UN statistics" })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Dashboard tools" }).click();
  await expect(page.getByRole("menuitem", { name: "NDC AI", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Coverage & methodology" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.screenshot({ path: "test-results/dashboard-simple-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(board.locator("[data-target-row=t1]")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/dashboard-simple-phone.png", fullPage: true });
});
