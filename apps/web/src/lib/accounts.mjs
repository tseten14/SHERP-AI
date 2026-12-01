import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
const USERNAME = /^[a-z0-9_]{3,32}$/;

let ready;

export function normalizeUsername(value) {
  const username = String(value ?? "").trim().toLowerCase();
  return USERNAME.test(username) ? username : "";
}

function databaseFile() {
  if (process.env.SHERPAI_ACCOUNTS_DB) return process.env.SHERPAI_ACCOUNTS_DB;
  const candidates = [
    resolve(process.cwd(), ".local-db"),
    resolve(process.cwd(), "../../.local-db"),
  ];
  const directory =
    candidates.find(
      (dir) => existsSync(join(dir, "postgres")) || existsSync(join(dir, "socket")),
    ) ??
    candidates.find((dir) => existsSync(dir)) ??
    candidates[1];
  mkdirSync(directory, { recursive: true });
  return join(directory, "studio-accounts.sqlite");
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
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function openAccounts() {
  if (!ready) {
    ready = prepare().catch((error) => {
      ready = undefined;
      throw error;
    });
  }
  return ready;
}

async function prepare() {
  const file = databaseFile();
  mkdirSync(dirname(file), { recursive: true });
  const database = new DatabaseSync(file, { timeout: 5000 });
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )
  `);
  const username = normalizeUsername(process.env.SHERPAI_GATE_USER);
  const password = process.env.SHERPAI_GATE_PASSWORD ?? "";
  if (username && password.length >= 8) {
    const passwordHash = await hashPassword(password);
    const existing = database
      .prepare("SELECT password_hash FROM accounts WHERE username = ?")
      .get(username);
    if (!existing) {
      database
        .prepare(
          "INSERT INTO accounts (username, password_hash) VALUES (?, ?) ON CONFLICT(username) DO NOTHING",
        )
        .run(username, passwordHash);
    } else if (!(await passwordMatchesHash(password, existing.password_hash))) {
      database
        .prepare("UPDATE accounts SET password_hash = ? WHERE username = ?")
        .run(passwordHash, username);
    }
  }
  return database;
}

export async function createAccount(username, password, confirm) {
  const name = normalizeUsername(username);
  if (!name) return { ok: false, error: "invalid" };
  if (String(password).length < 8 || String(password).length > 200)
    return { ok: false, error: "short" };
  if (password !== confirm) return { ok: false, error: "mismatch" };

  const database = await openAccounts();
  const existing = database
    .prepare("SELECT id FROM accounts WHERE username = ?")
    .get(name);
  if (existing) return { ok: false, error: "taken" };
  try {
    database
      .prepare("INSERT INTO accounts (username, password_hash) VALUES (?, ?)")
      .run(name, await hashPassword(password));
  } catch (error) {
    if (String(error).includes("UNIQUE")) return { ok: false, error: "taken" };
    throw error;
  }
  return { ok: true, username: name };
}

export async function verifyAccount(username, password) {
  const name = normalizeUsername(username);
  if (!name || !password) return null;
  const database = await openAccounts();
  const row = database
    .prepare("SELECT username, password_hash FROM accounts WHERE username = ?")
    .get(name);
  if (!row || !(await passwordMatchesHash(password, row.password_hash))) return null;
  return row.username;
}
