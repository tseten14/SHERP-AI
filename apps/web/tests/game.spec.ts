import { expect, test } from "@playwright/test";
test.use({
  launchOptions: {
    channel: process.env.CI ? undefined : "chrome",
    args: ["--enable-unsafe-swiftshader"],
  },
});
test("scanner preserves canonical records and rejects late responses across toggles", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      override postMessage(
        message: unknown,
        options?: StructuredSerializeOptions,
      ) {
        const sample = message as { type: string; shape: string; run: number };
        if (sample.type === "sample" && sample.shape === "circle") {
          const event = (id: string) => ({
            id,
            source: "osm",
            source_id: id,
            class: "furniture",
            subclass: "bench",
            source_refs: JSON.stringify([{ source: "osm", source_id: id }]),
            at: [-83.74, 42.27],
            distance: 4,
            verified: false,
          });
          const deliver = (ids: string[]) =>
            this.dispatchEvent(
              new MessageEvent("message", {
                data: { run: sample.run, reading: ids.map(event) },
              }),
            );
          Object.assign(window, {
            lateGameReply: () => deliver(["late"]),
            repeatGameReply: () => deliver(["one", "two", "one"]),
          });
          deliver(["one", "two"]);
          return;
        }
        super.postMessage(message, options ?? {});
      }
    };
  });
  await page.goto("/map");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Game Mode").click();
  await button("Scanner off").click();
  await expect(button("Collection (2)")).toBeVisible();
  await page.evaluate(() => Reflect.get(window, "repeatGameReply")());
  await button("Scanner on").click();
  await page.evaluate(() => Reflect.get(window, "lateGameReply")());
  await expect(button("Collection (2)")).toBeVisible();
  await button("Scanner off").click();
  await button("Scanner on").click();
  await expect(button("Collection (2)")).toBeVisible();
  await button("Explore").click();
  await button("Game Mode").click();
  await expect(button("Scanner off")).toBeVisible();
  await button("Collection (2)").click();
  await page.locator(".game-list button").first().click();
  await expect(page.locator(".city-object-detail")).toContainText("Unverified");
  await expect(page.locator(".city-object-detail")).toContainText("one");
  await button("Recenter car").click();
  await page.getByText("Workspaces", {exact: true}).click();
  await page.getByRole("link", {name:"Traffic GeoAI", exact:true}).click();
  await expect(page).toHaveURL("/tools/traffic-geoai");
  const accepted = await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keydown", {
    key:"g", code:"KeyG", bubbles:true, cancelable:true,
  })));
  expect(accepted).toBe(true);
  await page.goBack();
  await expect(button("Scanner off")).toBeVisible();
  await button("New game").click();
  await expect(button("Collection (0)")).toBeVisible();
});
