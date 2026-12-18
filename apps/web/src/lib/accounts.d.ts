export function accountServiceConfigured(): boolean;
export function accountServiceReady(): Promise<boolean>;
export function normalizeUsername(value: string): string;
export function isMappingOperator(value: string): boolean;
export function registrationOpen(): boolean;
export function admitAccountRequest(
  action: "login" | "signup",
  username?: string,
): Promise<boolean>;
export function admitApiRequest(
  action: "city-cv" | "drive-runs" | "geodata" | "mapdiff" | "chat",
  username: string,
): Promise<boolean>;
export function clearAccountLoginAttempts(username: string): Promise<void>;

export function createAccount(
  username: string,
  password: string,
  confirm: string,
): Promise<{ ok: true; username: string } | { ok: false; error: string }>;

export function verifyAccount(
  username: string,
  password: string,
): Promise<string | null>;

export function recordPasswordLogin(username: string): Promise<void>;

export function loginWithGoogle(profile: {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}): Promise<string | null>;

export function googleUsernameBase(email: string): string;
