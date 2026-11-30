/**
 * apiFetch — the single place the review API is called from.
 *
 * WHAT
 * A thin `fetch` wrapper that attaches the shared API key header when one is
 * configured, and always attaches the current area header, so every backend
 * request lands in the right area's data.
 *
 * WHY
 * The backend now requires `X-API-Key` on every endpoint that can change stored
 * data or start a scan. Threading that header through two dozen call sites would
 * guarantee that one of them is eventually missed — and a missed header is a
 * silent 401 in the middle of a review session. One wrapper means the key is
 * either configured for the whole app or for none of it.
 *
 * The same reasoning applies to `X-CV-Area` (see backend/pipeline/areas.py):
 * missing it on one call site would mean that one request silently falls back
 * to the server's default area instead of whichever one the user actually has
 * open, which is a data-isolation bug, not a cosmetic one.
 *
 * CONFIGURATION
 * Prefer the Vite dev proxy injecting `REVIEW_API_KEY` from the repo-root `.env`
 * (see frontend/vite.config.ts) so the secret never lands in the browser bundle.
 * Fallback: `VITE_REVIEW_API_KEY` in `frontend/.env.local` for builds without a
 * proxy. Leave both unset for local work when the API does not enforce a key.
 *
 * Non-technical: the badge the website shows the server so it is allowed to save
 * your decisions, plus a label saying which place's map you're looking at.
 */

import { getReviewerId } from "./reviewerId";

const API_KEY = import.meta.env.VITE_REVIEW_API_KEY?.trim();

let currentArea = "ann_arbor";

/** Called once by AreaApp when a `/:areaSlug` route mounts (or switches). */
export function setApiArea(slug: string): void {
  currentArea = slug;
}

/** The area every apiFetch call currently carries — for the few callers (static
 * GeoJSON fallbacks under `/data/...`) that build a URL outside apiFetch itself. */
export function getApiArea(): string {
  return currentArea;
}

export function apiFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set("X-CV-Area", currentArea);
  headers.set("X-Reviewer", getReviewerId());
  if (API_KEY) headers.set("X-API-Key", API_KEY);
  const method = (init?.method || "GET").toUpperCase();
  const mutation =
    !["GET", "HEAD", "OPTIONS"].includes(method) &&
    !String(input).endsWith("/api/detections/import-check");
  const persistsSharedData =
    mutation && !/\/api\/(?:jobs(?:\/|\?|$)|paint(?:\?|$))/.test(String(input));
  const isLogin = String(input).endsWith("/api/auth/login");
  if (mutation && !isLogin) {
    connection.pending++;
    emitConnection();
  }
  const url = typeof input === "string" && input.startsWith("/api/")
    ? import.meta.env.BASE_URL + input.slice(1)
    : input;
  return fetch(url, { ...init, headers })
    .then((response) => {
      if (response.status === 401 && !isLogin) {
        window.dispatchEvent(new Event("cv:auth-expired"));
        sessionStorage.removeItem("cv.session");
      }
      if (response.status === 503) connection.offline = true;
      else if (response.ok && String(input).includes("/api/health"))
        connection.offline = false;
      if (mutation && !isLogin) {
        if (response.ok) {
          if (persistsSharedData) connection.lastSaved = Date.now();
          connection.error = "";
        } else
          connection.error =
            response.status === 409
              ? "Conflict — refresh and inspect before retrying."
              : `Request failed (${response.status}); check the result before retrying.`;
      }
      emitConnection();
      return response;
    })
    .catch((error) => {
      if (init?.signal?.aborted || error?.name === "AbortError") throw error;
      connection.offline = true;
      if (mutation)
        connection.error =
          "Save could not be confirmed. Reconnect and check shared data.";
      emitConnection();
      throw error;
    })
    .finally(() => {
      if (mutation && !isLogin) {
        connection.pending--;
        emitConnection();
      }
    });
}

/** True when this build was given a key to send. */
export function hasApiKey(): boolean {
  return Boolean(API_KEY);
}

export const connection = {
  offline: false,
  pending: 0,
  lastSaved: 0,
  error: "",
};
function emitConnection() {
  window.dispatchEvent(new Event("cv:connection"));
}

const API_KEY_HINT =
  "API key required — set REVIEW_API_KEY in the repo-root .env (the Vite dev proxy injects it automatically).";

/**
 * Collapse multi-line database / libpq dumps into a short sidebar message.
 * Backend already sanitizes most cases; this is a second line of defense for
 * older API builds or errors that bypass connect().
 */
export function humanizeApiError(message: string): string {
  const text = (message || "").trim();
  if (!text) return text;
  const low = text.toLowerCase();
  if (
    low.includes("load failed") ||
    low.includes("failed to fetch") ||
    low.includes("networkerror") ||
    low.includes("network error")
  ) {
    return "Could not reach the review API. Keep npm run dev running so the API and SAM 3 stay up, then scan again.";
  }
  if (low.includes("password authentication failed")) {
    return (
      "Database password authentication failed. Check DATABASE_URL in .env " +
      "(Supabase Session pooler uses postgres.<project-ref> and a URL-encoded password)."
    );
  }
  if (
    low.includes("multiple connection attempts failed") ||
    (low.includes("connection failed:") && low.includes("pooler.supabase.com"))
  ) {
    return (
      "Could not connect to the database. Check DATABASE_URL " +
      "(Supabase pooler vs Direct host, password, and network)."
    );
  }
  // Drop repeated libpq attempt blocks — keep the first meaningful line.
  const first =
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) || text;
  if (first.length > 280) return `${first.slice(0, 277)}…`;
  return first;
}

/** Parse a failed API response into a user-visible message. */
export async function readApiErrorMessage(
  res: Response,
  fallback = `Request failed (${res.status})`,
): Promise<string> {
  if (res.status === 401) {
    return sessionStorage.getItem("cv.session")
      ? "Your session expired. Sign in to the shared service and retry."
      : API_KEY_HINT;
  }
  try {
    const body = (await res.json()) as { detail?: unknown };
    if (typeof body.detail === "string") return humanizeApiError(body.detail);
    if (body.detail != null)
      return humanizeApiError(JSON.stringify(body.detail));
  } catch {
    /* keep fallback */
  }
  return humanizeApiError(fallback);
}
