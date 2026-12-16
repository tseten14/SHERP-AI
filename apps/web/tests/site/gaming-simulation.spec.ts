import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";

const downloadPath = "/api/gaming-simulation/download";

test("Gaming Simulation follows Driving Simulation and opens the local game feature", async ({
  page,
}) => {
  await page.goto("/");
  const directory = page.getByRole("region", { name: "Workspaces" });
  const hrefs = await directory
    .getByRole("link")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  const driving = hrefs.indexOf("/maps/realworld-simulation");
  expect(hrefs.slice(0, 4)).toEqual([
    "/maps/realworld-simulation",
    "/gaming-simulation",
    "/maps/gaming-simulation",
    "/maps/real-estate",
  ]);
  expect(hrefs[driving + 1]).toBe("/gaming-simulation");
  await directory
    .getByRole("link", { name: "Gaming Simulation", exact: true })
    .click();
  await expect(page).toHaveURL("/gaming-simulation");
  await expect(
    page.getByRole("heading", { name: "Gaming Simulation" }),
  ).toBeVisible();
  const preview = page.getByRole("img", { name: /native driving prototype/i });
  await preview.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      preview.evaluate((image) => (image as HTMLImageElement).naturalWidth),
    )
    .toBe(800);
  const captures = page.locator('img[src^="/api/gaming-simulation/captures/"]');
  const attribution = page.getByRole("link", {
    name: "OpenStreetMap contributors",
  });
  if (await attribution.count()) {
    await expect(captures).toHaveCount(3);
    await expect
      .poll(() =>
        captures.evaluateAll((images) =>
          images.every((image) => (image as HTMLImageElement).naturalWidth > 0),
        ),
      )
      .toBe(true);
  } else {
    await expect(captures).toHaveCount(0);
  }
  // Another offline check or the owner may already be driving on this Mac.
  await expect(
    page.getByRole("button", {
      name: /^(Launch Game|Game running|Launching…)$/,
    }),
  ).toBeVisible();
  const switcher = page.getByText("Workspaces", { exact: true });
  await switcher.press("Enter");
  const menu = page.getByRole("navigation", { name: "Project workspace" });
  await expect(
    menu.getByRole("link", { name: "Gaming Simulation", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");
  await expect(switcher).toBeFocused();
});

test("local artwork, keyboard gallery and release details work with external requests blocked", async ({
  page,
}) => {
  const remote: string[] = [];
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).hostname === "127.0.0.1")
      return route.continue();
    remote.push(route.request().url());
    return route.abort();
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(downloadPath, (route) => route.fulfill({ status: 404 }));
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 880 });
    await page.goto("/gaming-simulation");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.getByRole("button", { name: "View City after dark" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "City after dark" }),
    ).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(
      dialog.getByRole("heading", { name: "In the driver’s seat" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        dialog
          .getByRole("img")
          .evaluate((img) => (img as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "View City after dark" }),
    ).toBeFocused();
    await page.getByRole("button", { name: "Download Game" }).click();
    await expect(dialog.getByText("Download unavailable")).toBeVisible();
    await expect(dialog.getByRole("link")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Download Game" }),
    ).toBeFocused();
  }
  expect(remote).toEqual([]);
});

test("Free Roam reports loading, cancels and only overrides explicit choices", async ({
  page,
}) => {
  let stage: string | null = null;
  let vehicle = "suv";
  let graphics = "medium";
  const posts: Array<Record<string, string>> = [];
  await page.route(
    /\/(api\/gaming-simulation\/roam|local-games\/gaming-simulation\/free-roam)$/,
    (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        const headers = request.headers();
        posts.push(
          Object.fromEntries(
            Object.entries(headers).filter(([key]) =>
              key.startsWith("x-game-"),
            ),
          ),
        );
        stage = headers["x-game-action"] === "cancel" ? "exiting" : "engine";
        vehicle = headers["x-game-vehicle"] ?? vehicle;
        graphics = headers["x-game-graphics"] ?? graphics;
      }
      return route.fulfill({
        json: {
          available: true,
          running: stage ? "roam" : null,
          stage,
          vehicle,
          graphics,
        },
      });
    },
  );
  await page.goto("/gaming-simulation");
  const launch = page.getByRole("button", { name: "Launch Game" });
  const selectedCar = page.getByRole("combobox", { name: "Vehicle" });
  const quality = page.getByRole("combobox", { name: "Graphics quality" });
  const progress = page.getByRole("progressbar", { name: "Game startup" });
  await expect(selectedCar).toHaveValue("suv");
  await expect(quality).toHaveValue("medium");
  await selectedCar.selectOption("pickup");
  await launch.click();
  await expect(progress).toHaveAttribute("value", "0");
  await expect(selectedCar).toBeDisabled();
  stage = "vehicle";
  await expect(progress).toHaveAttribute("value", "1");
  stage = "world";
  await expect(progress).toHaveAttribute("value", "2");
  await page.getByRole("button", { name: "Cancel launch" }).click();
  await expect(page.getByText("Returning to SherpAI…")).toBeVisible();
  stage = null;
  await expect(launch).toBeEnabled();
  await page.getByRole("button", { name: "Reset to defaults" }).click();
  await expect(selectedCar).toHaveValue("sedan");
  await expect(quality).toHaveValue("auto");
  await launch.click();
  await expect(progress).toBeVisible();
  stage = "playable";
  await expect(
    page.getByRole("button", { name: "Game running" }),
  ).toBeDisabled();
  await expect(progress).toHaveCount(0);
  graphics = "high";
  stage = "paused";
  await expect(page.getByText(/is paused/)).toBeVisible();
  await expect(quality).toHaveValue("high");
  stage = null;
  await expect(launch).toBeEnabled();
  await launch.click();
  await expect(progress).toBeVisible();
  expect(posts).toEqual([
    { "x-game-vehicle": "pickup" },
    { "x-game-action": "cancel" },
    { "x-game-vehicle": "sedan", "x-game-graphics": "auto" },
    {},
  ]);
});

test.describe("mobile preview", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
  });
  test("shows the right controls for each world without contacting the native launcher", async ({
    page,
  }) => {
    const calls: string[] = [];
    await page.route(
      /\/(api\/gaming-simulation\/(roam|city|track)|local-games\/gaming-simulation.*)$/,
      (route) => {
        calls.push(route.request().url());
        return route.abort();
      },
    );
    await page.goto("/gaming-simulation");
    await expect(
      page.getByText(/Play on a Mac with Apple Silicon/),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Launch Game" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("combobox", { name: "Graphics quality" }),
    ).toBeDisabled();
    const world = page.getByRole("combobox", { name: "Game world" });
    const controls = page.getByRole("button", { name: "Controls" });
    for (const [mode, key] of [
      ["roam", "F11"],
      ["city", "Next street"],
      ["track", "Drive and steer"],
    ]) {
      await world.selectOption(mode);
      await controls.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText(key)).toBeVisible();
      if (mode === "roam") {
        await expect(dialog.getByText("Pause or resume")).toBeVisible();
        await expect(dialog.getByText("F1", { exact: true })).toBeVisible();
        await expect(dialog).toContainText("Exit to SherpAI");
      }
      if (mode === "city")
        await expect(dialog.getByText("Credits")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(controls).toBeFocused();
    }
    expect(calls).toEqual([]);
  });
});

test("a failed launch can be retried and a confirmed running game disables duplicate launches", async ({
  page,
}) => {
  let posts = 0;
  await page.route("**/api/gaming-simulation/*", (route) => {
    const launch = route.request().method() === "POST";
    if (launch) posts++;
    if (launch && posts === 1)
      return route.fulfill({
        status: 503,
        json: { error: "The native game could not start." },
      });
    return route.fulfill({
      json: { available: true, running: posts === 2 ? "track" : null },
    });
  });
  await page.goto("/gaming-simulation");
  await page.getByLabel("Game world").selectOption("track");
  const launch = page.getByRole("button", { name: "Launch Game" });
  await launch.click();
  await expect(
    page.getByText("The native game could not start."),
  ).toBeVisible();
  await launch.click();
  await expect(
    page.getByRole("button", { name: "Game running" }),
  ).toBeDisabled();
  await expect(page.getByText(/Physics test track is running/)).toBeVisible();
  expect(posts).toBe(2);
});

test("launcher bridge refuses a foreign origin and unknown worlds", async ({
  request,
}) => {
  expect(
    (
      await request.post("/api/gaming-simulation/city", {
        headers: { origin: "https://example.invalid" },
      })
    ).status(),
  ).toBe(403);
  expect([403, 404]).toContain(
    (await request.get("/api/gaming-simulation/unknown")).status(),
  );
});

test("a missing scene has a readable fallback and an unavailable local launcher can recover", async ({
  page,
}) => {
  let available = false;
  await page.route("**/gaming-preview/night-*.webp", (route) => route.abort());
  await page.route("**/api/gaming-simulation/roam", (route) =>
    route.fulfill({ json: { available, running: null } }),
  );
  await page.goto("/gaming-simulation");
  await expect(
    page.getByRole("button", { name: "Launch Game" }),
  ).toBeDisabled();
  await expect(
    page.getByText("Prepare the local engine and world files to launch."),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "View City after dark" })
    .scrollIntoViewIfNeeded();
  await expect(
    page.getByText("City after dark · Image unavailable"),
  ).toBeVisible();
  available = true;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("button", { name: "Launch Game" })).toBeEnabled();
});

test("switching to the map and back restores each document's network permissions", async ({
  page,
}) => {
  await page.goto("/gaming-simulation");
  for (const [label, path, map] of [
    ["Explore Map", "/map", true],
    ["Gaming Simulation", "/gaming-simulation", false],
  ] as const) {
    const menu = page.getByRole("navigation", { name: "Project workspace" });
    await page.locator("summary#workspace-switcher").click();
    const destination = menu.getByRole("link", { name: label, exact: true });
    const [document] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().isNavigationRequest() &&
          new URL(r.url()).pathname === path,
        { timeout: 10000 },
      ),
      destination.click(),
    ]);
    await expect(page).toHaveURL(path);
    const policy = document.headers()["content-security-policy"];
    expect(policy.includes("https://tiles.openfreemap.org")).toBe(map);
    expect(policy).not.toContain("wasm-unsafe-eval");
  }
});

test("only the signed-in local gallery can read city screenshots", async ({
  playwright,
  baseURL,
  request,
}) => {
  const publicClient = await playwright.request.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  const gallery = "/api/gaming-simulation/captures/";
  try {
    for (const path of [
      gallery + "ann-arbor.webp",
      "/api/gaming-simulation/roam",
      downloadPath,
    ]) {
      expect((await publicClient.get(path)).status()).toBe(401);
    }
    expect((await request.get(gallery + "other.webp")).status()).toBe(404);
  } finally {
    await publicClient.dispose();
  }
});

test("signed-in Mac package streams only from an isolated local test build", async ({
  page,
  request,
  playwright,
  baseURL,
}) => {
  const root = process.env.SHERPAI_GAME_DATA ?? "";
  // Never create or request the owner's archive. Use a new scratch profile per run.
  test.skip(
    process.platform !== "darwin" ||
      !/^\/private\/tmp\/sherpai-game-qa\.[a-zA-Z0-9]+$/.test(root),
    "Requires a temporary Mac gaming profile.",
  );
  expect(await realpath(root)).toBe(root);
  const dir = join(root, "builds");
  const zip = join(dir, "Ann Arbor.zip");
  const sidecar = zip + ".sha256";
  const bytes = Buffer.alloc(22);
  bytes.writeUInt32LE(0x06054b50); // Empty ZIP with an end-of-central-directory record.
  const sha = createHash("sha256").update(bytes).digest("hex");
  const headers = {
    "sec-fetch-site": "same-origin",
    referer: baseURL + "/gaming-simulation",
  };
  const anonymous = await playwright.request.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  await mkdir(dir);
  try {
    expect((await request.head(downloadPath, { headers })).status()).toBe(404);
    await writeFile(zip, bytes);
    expect((await request.head(downloadPath, { headers })).status()).toBe(404);
    await writeFile(sidecar, sha + "  Ann Arbor.zip\n");
    expect((await anonymous.get(downloadPath, { headers })).status()).toBe(401);
    const disallowed: Record<string, string>[] = [
      { "sec-fetch-site": "cross-site" },
      { origin: "https://example.invalid" },
      { forwarded: "for=192.0.2.1" },
      { "x-forwarded-for": "127.0.0.1, 192.0.2.1" },
      { "x-forwarded-host": "example.invalid" },
    ];
    for (const extra of disallowed) {
      expect(
        (
          await request.get(downloadPath, { headers: { ...headers, ...extra } })
        ).status(),
      ).toBe(404);
    }
    expect(
      (
        await request.get(downloadPath + "?file=../other", { headers })
      ).status(),
    ).toBe(404);
    const meta = await request.head(downloadPath, { headers });
    expect(meta.status()).toBe(200);
    expect(meta.headers()["x-package-bytes"]).toBe(String(bytes.length));
    expect(meta.headers()["cache-control"]).toContain("no-store");
    expect(meta.headers()["content-disposition"]).toBe(
      'attachment; filename="Ann Arbor.zip"',
    );
    await page.goto("/gaming-simulation");
    await page.getByRole("button", { name: "Download Game" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Play Ann Arbor.command")).toBeVisible();
    const pending = page.waitForEvent("download");
    await dialog
      .getByRole("link", { name: /Download Ann Arbor\.zip .*MB/ })
      .click();
    const download = await pending;
    expect(download.suggestedFilename()).toBe("Ann Arbor.zip");
    expect(await readFile(await download.path())).toEqual(bytes);
    await writeFile(sidecar, "0".repeat(64) + "  Ann Arbor.zip\n");
    expect((await request.get(downloadPath, { headers })).status()).toBe(404);
    await rm(sidecar);
    await symlink(zip, sidecar);
    expect((await request.head(downloadPath, { headers })).status()).toBe(404);
    await rm(sidecar);
    await writeFile(sidecar, sha + "  Ann Arbor.zip\n");
    await rm(zip);
    await symlink(sidecar, zip);
    expect((await request.head(downloadPath, { headers })).status()).toBe(404);
  } finally {
    await anonymous.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});
