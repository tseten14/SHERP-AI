import { randomUUID } from "node:crypto";
import {
  checkQuota,
  deliverInquiry,
  deliveryConfig,
  retryAfter,
} from "@/lib/inquiry-delivery";
import { idPattern, inquiryLimits, parseInquiry } from "@/lib/inquiry-schema";

export const runtime = "nodejs";

async function readBody(request: Request) {
  if (!request.body) return { status: 400 } as const;
  if (Number(request.headers.get("content-length")) > inquiryLimits.payload)
    return { status: 413 } as const;

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let body = "";
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 5000);
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (timedOut) return { status: 408 } as const;
      if (done) break;
      size += value.byteLength;
      if (size > inquiryLimits.payload) {
        void reader.cancel().catch(() => {});
        return { status: 413 } as const;
      }
      body += decoder.decode(value, { stream: true });
    }
    return { input: JSON.parse(body + decoder.decode()) as unknown };
  } catch {
    void reader.cancel().catch(() => {});
    return { status: 400 } as const;
  } finally {
    clearTimeout(timer);
  }
}

function isAllowedOrigin(
  origin: string | null,
  config: NonNullable<ReturnType<typeof deliveryConfig>>,
) {
  return (
    origin !== null &&
    (config.mode === "live"
      ? origin === config.origin
      : /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(
          origin,
        ))
  );
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  const attempt = request.headers.get("idempotency-key");
  const submissionId = attempt && idPattern.test(attempt) ? attempt : undefined;
  function reply(
    status: number,
    message: string,
    mode?: "live" | "test",
    stage?: "configuration" | "quota" | "delivery",
  ) {
    if (status === 202 || status >= 500 || status === 429)
      console.info(
        JSON.stringify({
          event: "pilot_inquiry",
          requestId,
          submissionId,
          status,
          mode,
          stage,
        }),
      );
    return Response.json(
      { message, requestId, ...(mode ? { mode } : {}) },
      {
        status,
        headers: {
          "Cache-Control": "no-store",
          ...(status === 429 ? { "Retry-After": String(retryAfter) } : {}),
        },
      },
    );
  }

  const config = deliveryConfig();
  if (!config)
    return reply(
      503,
      "Online inquiries are currently unavailable.",
      undefined,
      "configuration",
    );
  if (
    !isAllowedOrigin(request.headers.get("origin"), config) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return reply(
      403,
      "Open the contact page on this site and try again.",
      config.mode,
    );
  }
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    return reply(415, "Unsupported inquiry format.", config.mode);
  }
  if (!submissionId)
    return reply(400, "Refresh the contact page and try again.", config.mode);

  const body = await readBody(request);
  if (body.status === 413)
    return reply(413, "This inquiry exceeds the allowed size.", config.mode);
  if (body.status === 408)
    return reply(408, "The upload took too long. Try again.", config.mode);
  if (body.status === 400)
    return reply(400, "This inquiry could not be read.", config.mode);
  const inquiry = parseInquiry(body.input);
  if (!inquiry)
    return reply(
      422,
      "Enter a valid reply email, name and short project description.",
      config.mode,
    );

  if (config.mode === "live") {
    try {
      if (!(await checkQuota(config, inquiry.email)))
        return reply(
          429,
          "The inquiry limit was reached. Please wait 15 minutes and try again.",
          config.mode,
          "quota",
        );
    } catch {
      return reply(
        503,
        "Inquiry protection is temporarily unavailable. Please try again shortly.",
        config.mode,
        "quota",
      );
    }
  }

  try {
    await deliverInquiry(config, inquiry, submissionId);
    return reply(
      202,
      config.mode === "test"
        ? "The test adapter accepted your inquiry. No email was sent."
        : "The email service accepted your inquiry. Inbox delivery is pending. SHERP-AI will reply by email if the inquiry reaches the studio.",
      config.mode,
      "delivery",
    );
  } catch {
    return reply(
      502,
      "We could not confirm acceptance by the delivery service. Your details are still here. Try again using the same form.",
      config.mode,
      "delivery",
    );
  }
}
