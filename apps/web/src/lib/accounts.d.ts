export function normalizeUsername(value: string): string;

export function createAccount(
  username: string,
  password: string,
  confirm: string,
): Promise<{ ok: true; username: string } | { ok: false; error: string }>;

export function verifyAccount(
  username: string,
  password: string,
): Promise<string | null>;
