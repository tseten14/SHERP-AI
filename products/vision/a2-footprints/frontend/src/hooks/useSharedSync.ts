/**
 * useSharedSync — keep this browser current with the other reviewer's edits.
 *
 * WHAT
 * Polls `/api/sync-state` (two short change tokens) and calls back when the
 * detections or the grid-review progress moved since the last look.
 *
 * WHY
 * Two people review the same Supabase database at once. Every screen loads
 * buildings and grid progress on open and afterwards only patches its own
 * changes, so a colleague's confirms and finished cells stayed invisible until
 * someone reloaded the page.
 *
 * NOTES
 * - The first observation is a baseline, not a change: opening the app must
 *   not trigger a second full load.
 * - A callback that resolves `false` did not apply its result (for example a
 *   local mark was in flight); the baseline is left alone so the next poll
 *   tries again instead of silently skipping that change.
 * - Own edits move the tokens too. That costs one extra refresh, which every
 *   verdict already does on its own, so it is not filtered out.
 *
 * Non-technical: every few seconds, asks the server "did anyone change
 * anything?" and refreshes the map if so.
 */

import { useEffect, useRef } from "react";
import { fetchSyncState, type SyncState } from "../lib/detectionsApi";

export const SHARED_SYNC_MS = 15_000;

type Applied = Promise<boolean | void> | boolean | void;

export interface UseSharedSyncDeps {
  /** Poll only while the API is reachable. */
  enabled: boolean;
  /** Refresh after establishing the baseline to close the desktop startup race. */
  initialRefresh?: boolean;
  onDetectionsChanged: () => Applied;
  onGridChanged: () => Applied;
}

export function useSharedSync(deps: UseSharedSyncDeps): void {
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const seenRef = useRef<SyncState | null>(null);
  const { enabled, initialRefresh = false } = deps;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let inFlight = false;
    let timer: number | null = null;
    let initialDetections = initialRefresh;
    let initialGrid = initialRefresh;

    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const next = await fetchSyncState();
        if (cancelled || !next) return;
        const seen = seenRef.current;
        if (!seen) {
          seenRef.current = next;
          if (!initialRefresh) return;
        }
        const baseline = seenRef.current!;
        const updated = { ...baseline };
        if (initialDetections || next.detections !== baseline.detections) {
          const applied = await depsRef.current.onDetectionsChanged();
          if (cancelled) return;
          if (applied !== false) {
            updated.detections = next.detections;
            initialDetections = false;
          }
        }
        if (initialGrid || next.grid !== baseline.grid) {
          const applied = await depsRef.current.onGridChanged();
          if (cancelled) return;
          if (applied !== false) {
            updated.grid = next.grid;
            initialGrid = false;
          }
        }
        if (!cancelled) seenRef.current = updated;
      } catch {
        // Keep the last baseline and retry. A transient refresh failure must
        // not stop synchronization for the rest of this review session.
      } finally {
        inFlight = false;
      }
    };

    const tick = async () => {
      if (cancelled) return;
      if (!document.hidden) await poll();
      if (cancelled) return;
      timer = window.setTimeout(() => void tick(), SHARED_SYNC_MS);
    };
    void tick();

    const onVisible = () => {
      if (!document.hidden) void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      cancelled = true;
      if (timer != null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [enabled, initialRefresh]);
}
