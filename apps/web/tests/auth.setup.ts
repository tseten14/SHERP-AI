import { mkdirSync } from "node:fs";
import { expect, test as setup } from "@playwright/test";

const authFile = "tests/.auth/user.json";

setup("sign in once for the rest of the suite", async ({ page }) => {
  const username = process.env.SHERPAI_GATE_USER;
  const password = process.env.SHERPAI_GATE_PASSWORD;
  if (!username || !password)
    throw new Error("Set SHERPAI_GATE_USER and SHERPAI_GATE_PASSWORD in apps/web/.env.local.");

  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  mkdirSync("tests/.auth", { recursive: true });
  await page.context().storageState({ path: authFile });
});
