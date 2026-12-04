import { type NextRequest } from "next/server";
import { propertyTitle } from "@/features/real-estate/model";
import { cityProperty } from "@/lib/real-estate/city";
import {
  enquiryEnabled,
  parseEnquiry,
  smallJson,
  submitEnquiry,
} from "@/lib/real-estate/enquiry";
import { sameMapOrigin } from "@/lib/map/origin";
import { GATE_COOKIE, parseGateSession } from "@/lib/site-gate.mjs";
export const runtime = "nodejs";
const send = (
  body: unknown,
  status: number,
  extra: Record<string, string> = {},
) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...extra },
  });
export async function POST(request: NextRequest) {
  const author = await parseGateSession(
    request.cookies.get(GATE_COOKIE)?.value,
  );
  if (!author) return send({ error: "Sign in to send an enquiry." }, 401);
  if (
    !sameMapOrigin(request) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return send(
      { error: "Submit enquiries from the Real Estate workspace." },
      403,
    );
  if (!enquiryEnabled())
    return send(
      { error: "Enquiries are unavailable on this installation." },
      503,
    );
  const input = parseEnquiry(await smallJson(request));
  if (!input)
    return send(
      { error: "Check your contact details, property and message." },
      400,
    );
  try {
    const detail = await cityProperty(input.propertyId);
    if (!detail)
      return send({ error: "Property record could not be verified." }, 404);
    const id = submitEnquiry(
      author.username,
      detail.property.address ||
        `${propertyTitle(detail.property)} (${input.propertyId})`,
      input,
    );
    if (!id)
      return send(
        { error: "Enquiry limit reached. Try again in an hour." },
        429,
        { "Retry-After": "3600" },
      );
    return send({ id }, 201);
  } catch {
    return send({ error: "Could not save the enquiry. Try again later." }, 503);
  }
}
