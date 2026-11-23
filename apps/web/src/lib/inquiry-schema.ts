export const inquiryLimits = {
  name: 100,
  email: 254,
  context: 2000,
  payload: 12 * 1024,
};
export const emailPattern =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
export const idPattern =
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

export type Inquiry = { name: string; email: string; context: string };
export type InquiryResult = {
  message: string;
  requestId?: string;
  mode?: "test" | "live";
};

export function parseInquiry(input: unknown): Inquiry | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const { name, email, context, website } = input as Record<string, unknown>;
  if (
    typeof name !== "string" ||
    typeof email !== "string" ||
    typeof context !== "string" ||
    website !== ""
  )
    return null;
  const cleaned = {
    name: name.trim(),
    email: email.trim(),
    context: context.trim(),
  };
  if (
    cleaned.name.length < 1 ||
    cleaned.name.length > inquiryLimits.name ||
    cleaned.email.length > inquiryLimits.email ||
    !emailPattern.test(cleaned.email) ||
    cleaned.context.length < 1 ||
    cleaned.context.length > inquiryLimits.context ||
    /[\x00-\x1f\x7f]/.test(cleaned.name) ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(cleaned.context)
  )
    return null;
  return cleaned;
}
