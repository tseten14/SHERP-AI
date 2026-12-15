import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("chat handles follow-ups, keyboard controls and clearing", async ({
  page,
}) => {
  const questions: unknown[] = [];
  await page.route("**/api/chat", (route) => {
    questions.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        answer: "Choose Navigation.",
        link: { href: "/map", label: "Explore Map" },
      },
    });
  });
  await page.goto("/?private=value");
  const button = page.getByRole("button", { name: "Ask SherpAI" });
  await button.click();
  const panel = page.getByRole("dialog", { name: "Ask SherpAI" });
  const input = panel.getByRole("textbox");
  await expect(input).toBeFocused();
  await expect(
    panel.getByRole("button", { name: "Send question" }),
  ).toBeDisabled();
  await input.fill("Where do I get directions?");
  await input.press("Enter");
  await expect(
    panel.getByRole("link", { name: "Explore Map" }),
  ).toHaveAttribute("href", "/map");
  await input.press("Escape");
  await expect(button).toBeFocused();
  await button.click();
  await input.fill("And then?");
  await panel.getByRole("button", { name: "Send question" }).click();
  await expect(panel.getByText("Choose Navigation.")).toHaveCount(2);
  expect(questions).toEqual([
    { page: "/", question: "Where do I get directions?", history: [] },
    {
      page: "/",
      question: "And then?",
      history: [
        {
          question: "Where do I get directions?",
          answer: "Choose Navigation.",
        },
      ],
    },
  ]);
  await panel.getByRole("button", { name: "Clear chat" }).click();
  await expect(panel.getByRole("log")).toBeEmpty();
  await expect(input).toBeFocused();
  const scan = await new AxeBuilder({ page }).include("dialog").analyze();
  expect(scan.violations.map((v) => v.id)).toEqual([]);
});

test("mobile workspace prompts use the page path and retain failed questions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  await page.route("**/api/chat", (route) =>
    route.fulfill({ status: 429, json: {} }),
  );
  await page.goto("/tools/geodata-engine?private=hidden");
  await page.getByRole("button", { name: "Ask SherpAI" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeInViewport({ ratio: 0.98 });
  const question = "How do I validate a CSV?";
  const sent = page.waitForRequest("**/api/chat");
  await dialog.getByRole("button", { name: question }).click();
  expect((await sent).postDataJSON()).toEqual({
    question,
    page: "/tools/geodata-engine",
    history: [],
  });
  await expect(dialog.getByRole("alert")).toContainText("wait a minute");
  await expect(dialog.getByRole("textbox")).toHaveValue(question);
  await dialog.getByRole("link", { name: "User guide" }).click();
  await expect(page).toHaveURL("/settings/user-guide");
  await expect(dialog).toBeHidden();
});

test("the chat endpoint rejects invalid or cross-site requests before calling OpenAI", async ({
  request,
}) => {
  const data = { question: "test", page: "/", history: [] };
  expect(
    (
      await request.post("/api/chat", {
        data,
        headers: { origin: "https://other.example" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post("/api/chat", { data: { ...data, page: "/?secret=x" } })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post("/api/chat", {
        data: { ...data, question: "x".repeat(65000) },
      })
    ).status(),
  ).toBe(413);
  expect((await request.post("/api/chat", { data: "plain" })).status()).toBe(
    415,
  );
});
