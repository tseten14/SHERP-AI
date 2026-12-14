import { expect, test } from "@playwright/test";
import { SceneCache } from "../../src/lib/map/scene-cache";

test("scene windows evict by encoded bytes and recency", () => {
  const cache = new SceneCache(24);
  const a = cache.encode("a", { id: "a" });
  cache.encode("b", { id: "b" });
  expect(cache.get("a")).toBe(a);
  cache.encode("c", { id: "c" });
  expect(cache.get("b")).toBeUndefined();
  expect(cache.get("a")).toBe(a);
  const large = { name: "街".repeat(5) };
  expect(
    JSON.parse(new TextDecoder().decode(cache.encode("big", large))),
  ).toEqual(large);
  expect(cache.get("big")).toBeUndefined();
  expect(cache.get("a")).toBe(a);
  cache.encode("a", { id: "new" });
  expect(cache.get("c")).toBeDefined();
});

test("small windows still honor the four-entry limit", () => {
  const cache = new SceneCache();
  for (const key of ["first", "second", "third", "fourth", "fifth"]) {
    cache.encode(key, { key });
  }
  expect(cache.get("first")).toBeUndefined();
  expect(cache.get("second")).toBeDefined();
});

test("revisiting an offline location preserves the exact scene and privacy headers", async ({
  request,
  playwright,
  baseURL,
}) => {
  const url = "/api/realworld/world?offline=1&radius=100&center=";
  const center = "-83.7447,42.2749";
  const first = await request.get(url + center);
  expect(first.status()).toBe(200);
  expect(first.headers()["cache-control"]).toBe("private, no-store");
  const nearby = await request.get(url + "-83.739,42.277");
  expect(nearby.status()).toBe(200);
  expect((await nearby.body()).equals(await first.body())).toBe(false);
  const repeat = await request.get(url + center);
  expect(repeat.headers()["cache-control"]).toBe("private, no-store");
  expect((await repeat.body()).equals(await first.body())).toBe(true);
  const guest = await playwright.request.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  try {
    const unauthorized = await guest.get(url + center);
    expect(unauthorized.status()).toBe(401);
    expect(unauthorized.headers()["cache-control"]).toBe("private, no-store");
  } finally {
    await guest.dispose();
  }
  const invalid = await request.get(url + "invalid");
  expect(invalid.status()).toBe(400);
  expect(invalid.headers()["cache-control"]).toBe("private, no-store");
});
