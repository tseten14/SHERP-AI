export const GATE_COOKIE: string;

export function issueGateToken(username: string): Promise<string>;
export function revokeGateToken(token: string | undefined): Promise<void>;

export function gateCookieAttributes(secure: boolean): {
  httpOnly: true;
  sameSite: "lax";
  path: "/";
  maxAge: number;
  secure: boolean;
};

export function gateTokenValid(token: string | undefined): Promise<boolean>;

export function parseGateSession(
  token: string | undefined,
): Promise<{ username: string; expiresAt: number } | null>;

export function readCookie(header: string | undefined, name: string): string;

export function requestOrigin(request: {
  url: string;
  headers: Headers;
}): string;

export function requestIsSecure(request: {
  url: string;
  headers: Headers;
}): boolean;

export function browserPostAllowed(request: {
  url: string;
  headers: Headers;
}): boolean;

export function safeNextPath(value: string | undefined): string;
