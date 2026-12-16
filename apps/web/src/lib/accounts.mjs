import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { postgresAccounts } from "./account-postgres.mjs";

const scrypt = promisify(scryptCallback);
const USERNAME = /^[a-z0-9_]{3,32}$/;
const SESSION_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const MAX_PASSWORD_LENGTH = 200;
const dummyPasswordHash = `scrypt$${Buffer.alloc(16).toString("base64url")}$${Buffer.alloc(32).toString("base64url")}`;

let ready;

export function normalizeUsername(value) {
  const username = String(value ?? "")
    .trim()
    .toLowerCase();
  return USERNAME.test(username) ? username : "";
}

export function isMappingOperator(value) {
  const username = normalizeUsername(value);
  const configured = [
    process.env.SHERPAI_GATE_USER,
    ...(process.env.SHERPAI_MAPPING_OPERATORS ?? "").split(","),
  ];
  return Boolean(
    username && configured.some((name) => normalizeUsername(name) === username),
  );
}

export function registrationOpen() {
  return (process.env.SHERPAI_SIGNUP_MODE ?? "open") === "open";
}

function databaseFile() {
  if (process.env.SHERPAI_ACCOUNTS_DB) return process.env.SHERPAI_ACCOUNTS_DB;
  // Resolve the local database on the running host, outside the build output.
  const candidates = [
    resolve(/*turbopackIgnore: true*/ process.cwd(), ".local-db"),
    resolve(/*turbopackIgnore: true*/ process.cwd(), "../../.local-db"),
  ];
  const directory =
    candidates.find(
      (dir) =>
        existsSync(/*turbopackIgnore: true*/ join(dir, "postgres")) ||
        existsSync(/*turbopackIgnore: true*/ join(dir, "socket")),
    ) ??
    candidates.find((dir) => existsSync(/*turbopackIgnore: true*/ dir)) ??
    candidates[1];
  return join(directory, "studio-accounts.sqlite");
}

function validNewPassword(password) {
  return (
    typeof password === "string" &&
    password.length >= 8 &&
    password.length <= MAX_PASSWORD_LENGTH
  );
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 32);
  return `scrypt$${salt.toString("base64url")}$${Buffer.from(hash).toString("base64url")}`;
}

async function passwordMatchesHash(password, stored) {
  try {
    const [method, salt, hash] = String(stored ?? "").split("$");
    if (method !== "scrypt" || !salt || !hash) return false;
    const actual = await scrypt(password, Buffer.from(salt, "base64url"), 32);
    const expected = Buffer.from(hash, "base64url");
    return (
      actual.length === expected.length && timingSafeEqual(actual, expected)
    );
  } catch {
    return false;
  }
}

// Concurrent requests share one initialization per process. Clear a rejected
// promise so the next request can retry after a transient database outage.
async function openAccounts() {
  if (!ready) {
    ready = prepare().catch((error) => {
      ready = undefined;
      throw error;
    });
  }
  return ready;
}

function sqliteAccounts() {
  const file = databaseFile();
  mkdirSync(/*turbopackIgnore: true*/ dirname(file), {
    recursive: true,
    mode: 0o700,
  });
  closeSync(openSync(/*turbopackIgnore: true*/ file, "a", 0o600));
  const database = new DatabaseSync(file, { timeout: 5000 });
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE IF NOT EXISTS gate_sessions (
      fingerprint TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS gate_session_expiry ON gate_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS gate_session_account ON gate_sessions(account_id);
    CREATE TABLE IF NOT EXISTS admission_windows (
      bucket TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS admission_window_expiry ON admission_windows(expires_at);
  `);
  const adapter = {
    get: (query, ...values) => database.prepare(query).get(...values),
    run: (query, ...values) => database.prepare(query).run(...values),
    async atomic(action) {
      database.exec("BEGIN IMMEDIATE");
      try {
        const result = await action(adapter);
        database.exec("COMMIT");
        return result;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return adapter;
}

export function accountServiceConfigured() {
  return Boolean(
    process.env.SHERPAI_GATE_SECRET &&
    (process.env.VERCEL !== "1" || process.env.SHERPAI_ACCOUNTS_DATABASE_URL),
  );
}

export async function accountServiceReady() {
  if (!accountServiceConfigured()) return false;
  if (process.env.VERCEL !== "1") return true;
  try {
    await openAccounts();
    return true;
  } catch {
    return false;
  }
}

async function prepare() {
  const url = process.env.SHERPAI_ACCOUNTS_DATABASE_URL;
  if (!url && process.env.VERCEL === "1")
    throw Error("Persistent account storage is not configured.");
  const database = url ? postgresAccounts(url) : sqliteAccounts();
  await database.initialize?.();
  const username = normalizeUsername(process.env.SHERPAI_GATE_USER);
  const password = process.env.SHERPAI_GATE_PASSWORD ?? "";
  if (username && validNewPassword(password)) {
    const existing = await database.get(
      "SELECT id, password_hash FROM accounts WHERE username = ?",
      username,
    );
    if (!existing) {
      await database.run(
        "INSERT INTO accounts (username, password_hash) VALUES (?, ?) ON CONFLICT(username) DO NOTHING",
        username,
        await hashPassword(password),
      );
    } else if (!(await passwordMatchesHash(password, existing.password_hash))) {
      const passwordHash = await hashPassword(password);
      // Invalidate sessions only when this process wins the password rotation.
      await database.atomic(async (tx) => {
        const result = await tx.run(
          "UPDATE accounts SET password_hash = ? WHERE username = ? AND password_hash = ?",
          passwordHash,
          username,
          existing.password_hash,
        );
        if (result.changes === 1)
          await tx.run(
            "DELETE FROM gate_sessions WHERE account_id = ?",
            existing.id,
          );
      });
    }
  }
  return database;
}

export async function createAccount(username, password, confirm) {
  if (!registrationOpen()) return { ok: false, error: "closed" };
  const name = normalizeUsername(username);
  if (!name) return { ok: false, error: "invalid" };
  if (!validNewPassword(password)) return { ok: false, error: "short" };
  if (password !== confirm) return { ok: false, error: "mismatch" };
  if (isMappingOperator(name)) return { ok: false, error: "taken" };

  const database = await openAccounts();
  const result = await database.run(
    "INSERT INTO accounts (username, password_hash) VALUES (?, ?) ON CONFLICT(username) DO NOTHING",
    name,
    await hashPassword(password),
  );
  if (result.changes !== 1) return { ok: false, error: "taken" };
  return { ok: true, username: name };
}

export async function verifyAccount(username, password) {
  const name = normalizeUsername(username);
  if (
    !name ||
    typeof password !== "string" ||
    !password ||
    password.length > MAX_PASSWORD_LENGTH
  )
    return null;
  const database = await openAccounts();
  const row = await database.get(
    "SELECT username, password_hash FROM accounts WHERE username = ?",
    name,
  );
  const matches = await passwordMatchesHash(
    password,
    row?.password_hash ?? dummyPasswordHash,
  );
  return matches && row ? row.username : null;
}

// SQLite and Postgres store only the token's HMAC. Rotating SHERPAI_GATE_SECRET
// invalidates existing cookies because their fingerprints no longer match.
function sessionFingerprint(token) {
  const secret = process.env.SHERPAI_GATE_SECRET;
  return secret && typeof token === "string" && SESSION_TOKEN.test(token)
    ? createHmac("sha256", secret).update(token).digest("base64url")
    : null;
}

export async function createGateSession(username, expiresAt) {
  const token = randomBytes(32).toString("base64url");
  const fingerprint = sessionFingerprint(token);
  if (!fingerprint) throw new Error("Account sessions are not configured.");
  const database = await openAccounts();
  await database.run(
    "DELETE FROM gate_sessions WHERE expires_at <= ?",
    Date.now(),
  );
  const result = await database.run(
    "INSERT INTO gate_sessions (fingerprint, account_id, expires_at) SELECT ?, id, ? FROM accounts WHERE username = ?",
    fingerprint,
    expiresAt,
    username,
  );
  if (result.changes !== 1) throw new Error("The account no longer exists.");
  return token;
}

export async function readGateSession(token) {
  const fingerprint = sessionFingerprint(token);
  if (!fingerprint) return null;
  const database = await openAccounts();
  const session = await database.get(
    'SELECT accounts.username, gate_sessions.expires_at AS "expiresAt" FROM gate_sessions JOIN accounts ON accounts.id = gate_sessions.account_id WHERE fingerprint = ? AND expires_at > ?',
    fingerprint,
    Date.now(),
  );
  return session
    ? { username: session.username, expiresAt: Number(session.expiresAt) }
    : null;
}

export async function deleteGateSession(token) {
  const fingerprint = sessionFingerprint(token);
  if (!fingerprint) return;
  const database = await openAccounts();
  await database.run(
    "DELETE FROM gate_sessions WHERE fingerprint = ?",
    fingerprint,
  );
}

const signInWindow = 15 * 60_000;
const sharedWindow = 60_000;

export async function admitAccountRequest(action, username, now = Date.now()) {
  const database = await openAccounts();
  await database.run(
    "DELETE FROM admission_windows WHERE expires_at <= ?",
    now,
  );
  const useWindow = `
    INSERT INTO admission_windows AS counter (bucket, expires_at, attempts) VALUES (?, ?, 1)
    ON CONFLICT(bucket) DO UPDATE SET attempts = counter.attempts + 1
      WHERE counter.attempts < ?
    RETURNING attempts
  `;
  const claimWindow = async (bucket, window, limit) =>
    Boolean(await database.get(useWindow, bucket, now + window, limit));
  if (action === "signup") return claimWindow("signup", sharedWindow, 20);
  if (!(await claimWindow("login", sharedWindow, 120))) return false;
  const name = normalizeUsername(username);
  return name ? claimWindow(`login:${name}`, signInWindow, 10) : true;
}

// Each value is [requests per account, requests for the installation] per minute.
const apiBudgets = {
  "city-cv": [100, 400],
  "drive-runs": [12, 120],
  geodata: [16, 96],
  mapdiff: [12, 60],
  chat: [8, 40],
};

export async function admitApiRequest(action, username, now = Date.now()) {
  const name = normalizeUsername(username);
  if (!name) return false;
  const [accountLimit, sharedLimit] = apiBudgets[action];
  const database = await openAccounts();

  // Both windows advance in one write. An exhausted account never consumes the
  // installation's remaining capacity, even with concurrent server processes.
  const claim = (tx) =>
    tx.run(
      `
    WITH limits (bucket, max_attempts) AS (VALUES (?, CAST(? AS INTEGER)), (?, CAST(? AS INTEGER)))
    INSERT INTO admission_windows AS counter (bucket, expires_at, attempts)
    SELECT bucket, ?, 1 FROM limits
    WHERE NOT EXISTS (
      SELECT 1 FROM limits AS budget
      JOIN admission_windows AS used ON used.bucket = budget.bucket
      WHERE used.expires_at > ? AND used.attempts >= budget.max_attempts
    )
    ON CONFLICT(bucket) DO UPDATE SET
      attempts = CASE WHEN counter.expires_at <= ? THEN 1 ELSE counter.attempts + 1 END,
      expires_at = CASE WHEN counter.expires_at <= ? THEN excluded.expires_at ELSE counter.expires_at END
  `,
      `api:${action}:${name}`,
      accountLimit,
      `api:${action}`,
      sharedLimit,
      now + sharedWindow,
      now,
      now,
      now,
    );
  // SQLite serializes the single write itself. Postgres must lock the two
  // budget checks together so concurrent functions cannot over-admit.
  const admitted = process.env.SHERPAI_ACCOUNTS_DATABASE_URL
    ? await database.atomic(claim)
    : await claim(database);
  return admitted.changes === 2;
}

export async function clearAccountLoginAttempts(username) {
  const name = normalizeUsername(username);
  if (!name) return;
  const database = await openAccounts();
  await database.run(
    "DELETE FROM admission_windows WHERE bucket = ?",
    `login:${name}`,
  );
}
