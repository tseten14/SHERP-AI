import { test, expect } from "@playwright/test";
import { OfflineNetwork } from "../src/features/realworld/offline-network";
import type { Coord } from "../src/features/realworld/geo";

test("local routing respects direction and rejects out-of-pack and disconnected endpoints", () => {
  const a: Coord = [-83.747, 42.279],
    b: Coord = [-83.741, 42.279],
    c: Coord = [-83.741, 42.275];
  const network = new OfflineNetwork([
    ["Liberty", 1, [a, b]],
    ["State", 0, [b, c]],
    [
      "Other",
      0,
      [
        [-83.76, 42.26],
        [-83.76, 42.27],
      ],
    ],
  ]);
  expect(network.route(a, c).turns[0].instruction).toBe(
    "Turn right onto State",
  );
  expect(() => network.route(c, a)).toThrow("No connected");
  expect(() => network.route(a, [-83.76, 42.26])).toThrow("No connected");
  expect(() => network.route(a, [-83.64, 42.26])).toThrow("Outside");
});

test("local car routing survives a disconnected reload and detects damaged streets", async ({
  page,
  baseURL,
}) => {
  // This journey checks the local graph, reload and recovery, including on
  // CPU-rendered browsers. Keep the full route and avoid a high-detail scene.
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 960, height: 600 });
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Low");
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/maps/realworld-simulation");
  await button("Ann Arbor Offline").click();
  await button("Prepare local streets").click({ timeout: 30000 });
  await button("Return to Online").waitFor();
  await expect(page).toHaveURL(/driving=offline/);
  const blocked: string[] = [];
  await page.route("**/*", (request) => {
    const url = new URL(request.request().url());
    if (
      url.origin !== new URL(baseURL!).origin ||
      /api\/(map\/route|realworld\/(transit|tiles))/.test(url.pathname)
    ) {
      blocked.push(url.pathname);
      return request.abort();
    }
    return request.continue();
  });
  await page.reload();
  await expect(button("Calculate route")).toBeEnabled({ timeout: 35000 });
  for (const [name, coord] of [
    ["Origin", "-83.7486026,42.2795872"],
    ["Destination", "-83.7406986,42.2751609"],
  ]) {
    const field = page.getByLabel(name, { exact: true });
    await field.fill(coord);
    await field.press("Enter");
    await button(coord).click();
  }
  await button("Calculate route").click();
  await expect(page.locator(".rw-next")).toContainText("South State Street", {
    timeout: 15000,
  });
  await page.getByLabel("Playback speed").selectOption("8");
  await button("Start route").click();
  await expect(page.locator(".rw-next")).toContainText("Destination reached", {
    timeout: 150_000,
  });
  expect(blocked).toEqual([]);
  await page.evaluate(async () => {
    const cache = await caches.open("sherpai-driving-streets-v1");
    const [key] = await cache.keys();
    await cache.put(key, new Response("bad"));
  });
  await page.reload();
  await expect(page.getByText(/checksum mismatch/)).toBeVisible({
    timeout: 15000,
  });
  await expect(button("Calculate route")).toBeDisabled();
  await button("Return to Online").click();
  await expect(button("Ann Arbor Offline")).toBeVisible();
});
