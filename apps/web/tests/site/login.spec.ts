import { expect, test } from "@playwright/test";

test("a new account is stored locally and can sign in", async ({ page }) => {
  const username = `player${Date.now().toString().slice(-8)}`;
  await page.goto("/signup");
  await expect(
    page.getByRole("heading", { name: "Create account" }),
  ).toBeVisible();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill("local-pass-1");
  await page.getByLabel("Confirm password").fill("local-pass-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill("local-pass-1");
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

test("a wrong password keeps the username and offers a clean retry", async ({
  page,
}) => {
  await page.goto("/login?next=/work");
  const username = page.getByLabel("Username");
  const password = page.getByLabel("Password", { exact: true });
  await username.fill("sherpa_14");
  await password.fill("not-the-password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".account-form").getByRole("alert")).toHaveText(
    "The username or password is incorrect.",
  );
  await expect(username).toHaveValue("sherpa_14");
  await expect(password).toHaveValue("");
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toBeFocused();
  await expect(page).toHaveURL("/login?next=/work");
});

test("the configured password opens the requested page and sign out closes it", async ({
  page,
}) => {
  const username = process.env.SHERPAI_GATE_USER;
  const password = process.env.SHERPAI_GATE_PASSWORD;
  if (!username || !password)
    throw new Error(
      "Set SHERPAI_GATE_USER and SHERPAI_GATE_PASSWORD in apps/web/.env.local.",
    );

  await page.goto("/login?next=/work");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/work");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await page.goto("/map");
  await expect(page).toHaveURL(/\/login\?next=/);
});

test("sign out clears a stale session and returns to sign in", async ({
  page,
  context,
  baseURL,
}) => {
  await context.addCookies([
    { name: "sherpai_gate", value: "stale", url: baseURL! },
  ]);
  const response = await page.request.post("/api/logout", { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  expect(new URL(response.headers().location).pathname).toBe("/login");
  expect(
    (await context.cookies()).some((cookie) => cookie.name === "sherpai_gate"),
  ).toBe(false);
});

test("the sign-in form works without JavaScript", async ({
  browser,
  baseURL,
}) => {
  const username = process.env.SHERPAI_GATE_USER;
  const password = process.env.SHERPAI_GATE_PASSWORD;
  if (!username || !password) throw new Error("Configure the test account.");
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
  });
  try {
    const page = await context.newPage();
    await page.goto("/login?next=/work");
    await expect(page.locator(".account-map img")).toBeVisible();
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/work");
  } finally {
    await context.close();
  }
});

test("the account map moves and can be paused with the keyboard", async ({
  page,
}) => {
  await page.goto("/login");
  const canvas = page.locator(".account-map-canvas[data-ready]");
  const frame = () =>
    canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  const start = await frame();
  await expect.poll(frame).not.toBe(start);
  await page
    .getByRole("button", { name: "Pause map", exact: true })
    .press("Enter");
  await expect(
    page.getByRole("button", { name: "Play map", exact: true }),
  ).toBeFocused();
  const paused = await frame();
  await canvas.evaluate(
    () => new Promise((resolve) => setTimeout(resolve, 180)),
  );
  expect(await frame()).toBe(paused);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/signup");
  await expect(
    page.getByRole("button", { name: "Play map", exact: true }),
  ).toBeVisible();
  const still = await frame();
  await canvas.evaluate(
    () => new Promise((resolve) => setTimeout(resolve, 180)),
  );
  expect(await frame()).toBe(still);
});

test("account help works before sign-in while the chat API stays private", async ({ page }) => {
  for (const path of ["/login", "/signup"]) {
    await page.goto(path);
    await page.getByRole("button", { name: "Ask SherpAI" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("How do I get an account?")).toBeVisible();
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
  }
  expect((await page.request.post("/api/chat", { data: {} })).status()).toBe(401);
});

test("visitors can watch the captioned film while the workspace stays private", async ({
  page,
}) => {
  const film = "/film/physical-world.mp4";
  let requested = false;
  let requestedFullPoster = false;
  page.on("request", (request) => {
    if (request.url().endsWith(film)) requested = true;
    if (request.url().endsWith("/film/physical-world.webp"))
      requestedFullPoster = true;
  });
  await page.goto("/");
  const preview = page.getByRole("link", { name: /Watch the film/ });
  await expect(preview).toHaveAttribute("href", film);
  expect(requested).toBe(false);
  expect(requestedFullPoster).toBe(false);
  await preview.press("Enter");
  const dialog = page.getByRole("dialog", { name: /physical world/ });
  await expect(dialog).toBeVisible();
  const player = dialog.locator("video");
  await expect(player).toHaveAttribute("src", film);
  await expect(player).toHaveAttribute("poster", "/film/physical-world.webp");
  await expect(player.locator("track")).toHaveAttribute("kind", "captions");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(preview).toBeFocused();
  await expect(page.locator("video")).not.toHaveAttribute("src", film);

  const range = await page.request.get(film, {
    headers: { Range: "bytes=0-15" },
    maxRedirects: 0,
  });
  expect(range.status()).toBe(206);
  expect(range.headers()["content-type"]).toContain("video/mp4");
  const captions = await page.request.get("/film/physical-world.vtt");
  expect(await captions.text()).toMatch(/^WEBVTT/);
  expect((await page.request.get("/map", { maxRedirects: 0 })).status()).toBe(307);
});
