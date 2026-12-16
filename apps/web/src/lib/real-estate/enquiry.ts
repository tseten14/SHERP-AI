import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import { lstatSync, openSync, closeSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { validId } from "@/features/real-estate/model";

const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
function field(value: unknown, limit: number) {
  return typeof value === "string" &&
    value.length <= limit &&
    !controls.test(value)
    ? value.trim()
    : "";
}
export function parseEnquiry(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const name = field(data.name, 100),
    email = field(data.email, 254),
    phone = field(data.phone, 40),
    message = field(data.message, 1800);
  if (
    !validId(data.propertyId) ||
    !name ||
    /[\r\n]/.test(name) ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ||
    (data.phone && !/^[+\d(). -]{5,40}$/.test(phone)) ||
    message.length < 10 ||
    data.website ||
    data.consent !== true
  )
    return null;
  return { propertyId: data.propertyId, name, email, phone, message };
}
export function enquiryEnabled() {
  const path = process.env.SHERPAI_REAL_ESTATE_ENQUIRIES_DB;
  return Boolean(path && isAbsolute(path) && process.env.SHERPAI_GATE_SECRET);
}
let store: { path: string; connection: DatabaseSync } | undefined;
function database() {
  const path = process.env.SHERPAI_REAL_ESTATE_ENQUIRIES_DB;
  if (!path || !enquiryEnabled()) throw Error("Enquiries disabled");
  if (store?.path === path) return store.connection;
  try {
    closeSync(openSync(path, "wx", 0o600));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const file = lstatSync(path);
  if (!file.isFile() || (file.mode & 0o077) !== 0)
    throw Error("Enquiry store must be a private regular file");
  const connection = new DatabaseSync(path);
  connection.exec(`PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS enquiries (
    id TEXT PRIMARY KEY, submitter TEXT NOT NULL, created INTEGER NOT NULL, property_id TEXT NOT NULL,
    address TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT, message TEXT NOT NULL
  ); CREATE INDEX IF NOT EXISTS enquiries_submitter_date ON enquiries(submitter,created);`);
  store?.connection.close();
  store = { path, connection };
  return connection;
}
export function submitEnquiry(
  account: string,
  address: string,
  data: NonNullable<ReturnType<typeof parseEnquiry>>,
) {
  // The HMAC identifies repeat submissions without storing the account name.
  // The enquiry still contains the contact details the user supplied.
  const subject = createHmac("sha256", process.env.SHERPAI_GATE_SECRET!)
    .update("real-estate-enquiry\0" + account)
    .digest("hex");
  const db = database(),
    now = Date.now();
  // Acquire the write lock before counting so concurrent submissions cannot
  // both claim the last available slot in the hourly quota.
  db.exec("BEGIN IMMEDIATE");
  try {
    const usage = db
      .prepare(
        "SELECT count(*) AS n FROM enquiries WHERE submitter=? AND created>=?",
      )
      .get(subject, now - 3600000);
    if (Number(usage?.n) >= 5) {
      db.exec("ROLLBACK");
      return null;
    }
    const id = randomUUID();
    db.prepare("INSERT INTO enquiries VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      id,
      subject,
      now,
      data.propertyId,
      address,
      data.name,
      data.email,
      data.phone || null,
      data.message,
    );
    db.exec("COMMIT");
    return id;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
export async function smallJson(request: Request) {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 8192 ||
    !request.body
  )
    return null;
  const reader = request.body.getReader(),
    decoder = new TextDecoder();
  let size = 0,
    body = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
