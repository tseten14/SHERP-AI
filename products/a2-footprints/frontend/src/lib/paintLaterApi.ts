/**
 * Paint-later pinpoints.
 *
 * What: Saves, lists, removes, and closes roof clicks that should be segmented
 *   later. Segmentation itself still goes through `/api/jobs/paint`.
 * Why: Painting one roof takes a few minutes. During a community walkthrough
 *   the reviewer only needs to mark where a building is missing, then mark the
 *   cell green, yellow, or light blue. The model runs after the meeting.
 * Fits: useScanTools calls these helpers. Nothing here writes grid_review_section
 *   or grid_community_review. A failed pin stays in the list so it can be retried.
 *
 * In plain English: remember a clicked roof now, and draw it later, without
 * changing whether that map square is already approved.
 */

import { API_BASE } from "../config";
import type { Feature } from "geojson";
import { apiFetch, humanizeApiError, readApiErrorMessage } from "./apiClient";

export interface PaintLaterPoint {
  id: number;
  lat: number;
  lng: number;
  cell_id: string | null;
  outside_city?: boolean;
  status: "queued" | "done" | "failed";
  error: string | null;
  detection_id: number | null;
}

export function isOutsidePaintArea(point: PaintLaterPoint): boolean {
  // A running API from before outside_city was added already stores this error.
  return point.outside_city ?? (point.error === "Point must be inside Ann Arbor city limits.");
}

async function readPoints(res: Response): Promise<PaintLaterPoint[] | { error: string }> {
  if (!res.ok) return { error: await readApiErrorMessage(res) };
  const body = (await res.json()) as { points?: PaintLaterPoint[] };
  return body.points ?? [];
}

/** Pins saved for this area, including ones that already failed and can be retried. */
export async function fetchPaintLater(): Promise<PaintLaterPoint[]> {
  try {
    const res = await apiFetch(`${API_BASE}/paint-later`);
    const body = await readPoints(res);
    if (!Array.isArray(body)) throw new Error(body.error);
    return body;
  } catch (error) {
    throw new Error(humanizeApiError(String(error)));
  }
}

/** One transaction stores the roof and closes the pin. Safe to retry after a lost response. */
export async function savePaintLater(
  id: number, geometry: NonNullable<Feature["geometry"]>,
): Promise<{ ok: true; feature: Feature } | { ok: false; error: string }> {
  try {
    const res = await apiFetch(`${API_BASE}/paint-later/${id}/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ geometry }),
    });
    if (!res.ok) return { ok: false, error: await readApiErrorMessage(res) };
    return { ok: true, feature: await res.json() as Feature };
  } catch (error) {
    return { ok: false, error: humanizeApiError(String(error)) };
  }
}

/** Store one click. The server records the grid cell but does not start the model. */
export async function addPaintLater(
  lat: number,
  lng: number,
): Promise<{ ok: true; point: PaintLaterPoint } | { ok: false; error: string }> {
  try {
    const res = await apiFetch(`${API_BASE}/paint-later`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lat, lng }),
    });
    if (!res.ok) return { ok: false, error: await readApiErrorMessage(res) };
    return { ok: true, point: (await res.json()) as PaintLaterPoint };
  } catch (e) {
    return { ok: false, error: humanizeApiError(String(e)) };
  }
}

/** Drop a pin the reviewer no longer wants painted. */
export async function deletePaintLater(id: number): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await apiFetch(`${API_BASE}/paint-later/${id}`, { method: "DELETE" });
    if (!res.ok) return { ok: false, error: await readApiErrorMessage(res) };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: humanizeApiError(String(e)) };
  }
}

/**
 * Close a pin after segmentation. Pass detection_id when a pending building was
 * saved, or error when it was not. Either way the cell's color is left alone.
 */
export async function finishPaintLater(
  id: number,
  result: { detection_id?: number; error?: string },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await apiFetch(`${API_BASE}/paint-later/${id}/result`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(result),
    });
    if (!res.ok) return { ok: false, error: await readApiErrorMessage(res) };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: humanizeApiError(String(e)) };
  }
}
