import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

const products = [
  { read: "/api/geodata/v1/validations", write: "/api/geodata/v1/validations" },
  {
    read: "/api/geodata/v1/validations",
    write: "/api/geodata/v1/validations/val_test/export",
  },
  {
    read: "/api/geodata/v1/maps",
    write: "/api/geodata/v1/validations/val_test/confirm",
  },
  { read: "/api/geodata/v1/maps", write: "/api/geodata/v1/maps/test/rollback" },
  { read: "/api/geodata/v1/datasets", write: "/api/geodata/v1/ingestions" },
  { read: "/api/mapdiff/v1/models", write: "/api/mapdiff/v1/predict" },
];

test("mapping reads and writes require a signed-in session", async ({
  baseURL,
  playwright,
}) => {
  const anonymous = await playwright.request.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  try {
    for (const product of products) {
      const read = await anonymous.get(product.read);
      const write = await anonymous.post(product.write, { data: {} });
      for (const response of [read, write]) {
        expect(response.status()).toBe(401);
        expect(response.headers()["cache-control"]).toBe("private, no-store");
      }
    }
  } finally {
    await anonymous.dispose();
  }
});

test("a self-registered account cannot run mapping operations", async ({
  baseURL,
  playwright,
}) => {
  const reader = await playwright.request.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  const username = `mapreader_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
  const password = randomUUID();
  try {
    const signup = await reader.post("/api/signup", {
      form: { username, password, confirm: password },
      maxRedirects: 0,
    });
    expect(signup.status()).toBe(303);
    expect(new URL(signup.headers().location).pathname).toBe("/");
    for (const product of products) {
      const response = await reader.post(product.write, { data: {} });
      expect(response.status()).toBe(403);
      expect(response.headers()["cache-control"]).toBe("private, no-store");
    }
  } finally {
    await reader.dispose();
  }
});

test("mapping operators can use only allowed routes and same-origin JSON writes", async ({
  baseURL,
  request,
}) => {
  for (const product of products) {
    const unknown = await request.get(`${product.read}/internal/status`);
    expect(unknown.status()).toBe(404);

    const crossOrigin = await request.post(product.write, {
      headers: { Origin: "https://example.invalid" },
      data: {},
    });
    expect(crossOrigin.status()).toBe(403);

    const invalidType = await request.post(product.write, {
      headers: { Origin: baseURL!, "Content-Type": "text/plain" },
      data: "invalid content type",
    });
    expect(invalidType.status()).toBe(415);
    expect(invalidType.headers()["cache-control"]).toBe("private, no-store");
  }
});

test("declared oversized mapping requests fail before consuming processing slots", async ({
  request,
}) => {
  for (const [path, limit] of [
    ["/api/geodata/v1/ingestions", 4_500_000],
    ["/api/mapdiff/v1/predict", 16 * 1024],
  ] as const) {
    const response = await request.post(path, {
      headers: { "Content-Type": "application/json" },
      data: JSON.stringify("x".repeat(limit - 1)),
    });
    expect(response.status()).toBe(413);
    expect(response.headers()["cache-control"]).toBe("private, no-store");
  }
});
