/**
 * Stable local reviewer label for Supabase detection_event.actor.
 *
 * Shared via X-Reviewer on every apiFetch mutation so collaborators on one
 * Supabase project can tell whose confirms/rejects are whose — without Auth.
 *
 * In plain English: Remembers who is reviewing, so decisions can be attributed to a person later.
 */

const STORAGE_KEY = "cv-reviewer-id";

/** Current reviewer id (defaults to "human"). */
export function getReviewerId(): string {
  try {
    const v = localStorage.getItem(STORAGE_KEY)?.trim();
    if (v) return v.slice(0, 120);
  } catch {
    /* private mode / SSR */
  }
  return "human";
}

/** Persist a reviewer display name for subsequent API calls. */
export function setReviewerId(name: string): void {
  const cleaned = name.trim().slice(0, 120) || "human";
  try {
    localStorage.setItem(STORAGE_KEY, cleaned);
  } catch {
    /* ignore */
  }
}
