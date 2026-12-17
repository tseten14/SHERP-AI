/**
 * Pure helper: which detection polygons need a Leaflet restyle after focus/verdict changes.
 * Used by FootprintMap so rapid Y/N does not call setStyle on every pending footprint.
 *
 * In plain English: Makes buildings easier to tap on a touchscreen than a precise mouse pointer would need.
 */

export function computeScanStyleTouchIds(opts: {
  focusedDetectionId: number | null | undefined;
  prevFocusId: number | null | undefined;
  detectionStatusById: Record<number, "confirmed" | "rejected">;
  prevStatusById: Record<number, "confirmed" | "rejected">;
  mergeSelectedIds: number[];
  /** Prior merge selection — used with mergeChanged to restyle only the delta. */
  prevMergeSelectedIds?: number[];
  mergeChanged: boolean;
}): number[] | null {
  const touched = new Set<number>();
  if (opts.focusedDetectionId != null) touched.add(opts.focusedDetectionId);
  if (opts.prevFocusId != null) touched.add(opts.prevFocusId);

  const prev = opts.prevStatusById;
  for (const [idStr, verdict] of Object.entries(opts.detectionStatusById)) {
    const id = Number(idStr);
    if (prev[id] !== verdict) touched.add(id);
  }
  for (const idStr of Object.keys(prev)) {
    const id = Number(idStr);
    if (!(idStr in opts.detectionStatusById)) touched.add(id);
  }
  for (const id of opts.mergeSelectedIds) touched.add(id);
  if (opts.mergeChanged) {
    for (const id of opts.prevMergeSelectedIds ?? []) touched.add(id);
  }

  if (touched.size === 0) return null;
  return [...touched];
}
