import { createHmac } from "node:crypto";
import { type Inquiry, emailPattern } from "./inquiry-schema";

const windowSeconds = 15 * 60;

export function approvedAddress(value?: string) {
  return value && value.length <= 254 && emailPattern.test(value)
    ? value
    : undefined;
}

function httpsOrigin(value?: string, requiredSuffix?: string) {
  try {
    const url = new URL(value ?? "");
    if (
      url.protocol === "https:" &&
      url.pathname === "/" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (!requiredSuffix || url.hostname.endsWith(requiredSuffix))
    )
      return url.origin;
  } catch {
    // An unset or malformed value keeps the integration unavailable.
  }
  return undefined;
}

export function deliveryConfig() {
  if (process.env.INQUIRY_MODE === "test" && !process.env.VERCEL_ENV)
    return { mode: "test" } as const;
  if (process.env.INQUIRY_MODE !== "resend") return null;

  const origin = httpsOrigin(process.env.INQUIRY_ORIGIN);
  const redisUrl = httpsOrigin(
    process.env.UPSTASH_REDIS_REST_URL,
    ".upstash.io",
  );
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const apiKey = process.env.RESEND_API_KEY;
  const from = approvedAddress(process.env.INQUIRY_FROM_EMAIL);
  const to = approvedAddress(process.env.INQUIRY_TO_EMAIL);
  const hashKey = process.env.INQUIRY_HASH_KEY;
  if (
    !origin ||
    !redisUrl ||
    !redisToken ||
    !apiKey ||
    !from ||
    !to ||
    !hashKey ||
    hashKey.length < 32
  )
    return null;
  return {
    mode: "live",
    origin,
    redisUrl,
    redisToken,
    apiKey,
    from,
    to,
    hashKey,
  } as const;
}

type DeliveryConfig = NonNullable<ReturnType<typeof deliveryConfig>>;
type LiveConfig = Extract<DeliveryConfig, { mode: "live" }>;

const quotaScript = `
local total = tonumber(redis.call('GET', KEYS[1]) or '0')
local sender = tonumber(redis.call('GET', KEYS[2]) or '0')
if total >= 30 or sender >= 5 then return 0 end
for i = 1, 2 do
  if redis.call('INCR', KEYS[i]) == 1 then redis.call('EXPIRE', KEYS[i], ARGV[1]) end
end
return 1
`;

export async function checkQuota(config: LiveConfig, email: string) {
  const siteKey = createHmac("sha256", config.hashKey)
    .update(config.origin)
    .digest("hex")
    .slice(0, 24);
  const sender = createHmac("sha256", config.hashKey)
    .update(email.toLowerCase())
    .digest("hex");
  const prefix = `sherp-inquiries:{${siteKey}}`;
  const response = await fetch(config.redisUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.redisToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([
      "EVAL",
      quotaScript,
      2,
      `${prefix}:all`,
      `${prefix}:${sender}`,
      windowSeconds,
    ]),
    signal: AbortSignal.timeout(2500),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Rate limiting unavailable");
  const { result } = await response.json();
  if (result !== 0 && result !== 1)
    throw new Error("Unexpected rate limiter response");
  return result === 1;
}

const testFailures = new Map<string, number>();

export async function deliverInquiry(
  config: DeliveryConfig,
  inquiry: Inquiry,
  id: string,
) {
  if (config.mode === "test") {
    // This fixture simulates a transient provider failure without emailing a real address.
    if (inquiry.email === "retry@example.test") {
      const now = Date.now();
      for (const [key, expiry] of testFailures)
        if (expiry <= now) testFailures.delete(key);
      if (!testFailures.has(id)) {
        if (testFailures.size >= 256) throw new Error("Test adapter is busy");
        testFailures.set(id, now + 10 * 60 * 1000);
        throw new Error("Test adapter simulated a provider failure");
      }
    }
    return;
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `pilot/${id}`,
    },
    body: JSON.stringify({
      from: config.from,
      to: [config.to],
      reply_to: inquiry.email,
      subject: `SHERP-AI pilot inquiry (${id})`,
      text: `Name: ${inquiry.name}\nReply email: ${inquiry.email}\n\n${inquiry.context}`,
    }),
    signal: AbortSignal.timeout(6500),
    redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("Delivery provider did not accept the request");
  }
  const result = await response.json();
  if (typeof result.id !== "string" || !result.id)
    throw new Error("Delivery acceptance could not be verified");
}

export const retryAfter = windowSeconds;
