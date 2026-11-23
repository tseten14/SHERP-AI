import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { checkQuota, deliverInquiry } from "../src/lib/inquiry-delivery";

const config = {
  mode: "live",
  origin: "https://studio.example",
  redisUrl: "https://quota.example",
  redisToken: "mock-redis-token",
  apiKey: "mock-sending-key",
  from: "sender@example.test",
  to: "recipient@example.test",
  hashKey: "mock-key-only-used-by-the-quota-test",
} as const;

test("shared quota sends only keyed counters and fails closed on invalid replies", async () => {
  const original = globalThis.fetch;
  const payloads: unknown[][] = [];
  const responses = [
    Response.json({ result: 1 }),
    Response.json({ result: 0 }),
    Response.json({ result: "unexpected" }),
  ];
  globalThis.fetch = async (input, init) => {
    expect(input).toBe(config.redisUrl);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const args = JSON.parse(String(init?.body));
    expect(args[0]).toBe("EVAL");
    expect(args[2]).toBe(2);
    expect(args[5]).toBe(900);
    expect(String(init?.body)).not.toContain("person@example.test");
    payloads.push(args);
    return responses.shift()!;
  };
  try {
    await expect(checkQuota(config, "person@example.test")).resolves.toBe(true);
    await expect(checkQuota(config, "Person@example.test")).resolves.toBe(
      false,
    );
    expect(payloads[0]?.slice(3)).toEqual(payloads[1]?.slice(3));
    await expect(checkQuota(config, "person@example.test")).rejects.toThrow();
  } finally {
    globalThis.fetch = original;
  }
});

test("mail adapter preserves the idempotency key and requires provider acceptance", async () => {
  const original = globalThis.fetch;
  const submissionId = randomUUID();
  const mockReply = [
    Response.json({ error: "mock failure" }, { status: 503 }),
    Response.json({ id: "mock-message-id" }),
    Response.json({}),
  ];
  globalThis.fetch = async (input, init) => {
    expect(input).toBe("https://api.resend.com/emails");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const headers = new Headers(init?.headers);
    expect(headers.get("idempotency-key")).toBe(`pilot/${submissionId}`);
    expect(JSON.parse(String(init?.body))).toMatchObject({
      from: config.from,
      to: [config.to],
      reply_to: "person@example.test",
      text: expect.stringContaining("Synthetic request"),
    });
    return mockReply.shift()!;
  };
  try {
    const inquiry = {
      name: "Fixture Reviewer",
      email: "person@example.test",
      context: "Synthetic request",
    };
    await expect(
      deliverInquiry(config, inquiry, submissionId),
    ).rejects.toThrow();
    await expect(
      deliverInquiry(config, inquiry, submissionId),
    ).resolves.toBeUndefined();
    await expect(
      deliverInquiry(config, inquiry, submissionId),
    ).rejects.toThrow();
  } finally {
    globalThis.fetch = original;
  }
});
