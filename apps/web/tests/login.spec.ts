import { expect, test } from "@playwright/test";

test("a new account is stored locally and can sign in", async ({ page }) => {
  const username = `player${Date.now().toString().slice(-8)}`;
  await page.goto("/signup");
  await expect(page.getByRole("heading", { name: "Create account" })).toBeVisible();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill("local-pass-1");
  await page.getByLabel("Confirm password").fill("local-pass-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill("local-pass-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto(`/signup?next=${encodeURIComponent("/signup?next=/signup")}`);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill("local-pass-1");
  await page.getByLabel("Confirm password").fill("local-pass-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".gate-error")).toHaveText(
    "That username is already in use.",
  );
  await expect(page).toHaveURL(/\/signup\?/);
});

test("a logged-out visit opens the sign-in page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("a wrong password stays on the sign-in form", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("sherpa_14");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByText("The username or password is incorrect."),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/login\?/);
});

test("the configured password opens the requested page and sign out closes it", async ({
  page,
}) => {
  const username = process.env.SHERPAI_GATE_USER;
  const password = process.env.SHERPAI_GATE_PASSWORD;
  if (!username || !password)
    throw new Error("Set SHERPAI_GATE_USER and SHERPAI_GATE_PASSWORD in apps/web/.env.local.");

  await page.goto("/login?next=/work");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/work");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/map");
  await expect(page).toHaveURL(/\/login\?next=/);
});
