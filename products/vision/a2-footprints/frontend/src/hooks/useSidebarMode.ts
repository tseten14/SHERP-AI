/**
 * useSidebarMode — which group of sidebar panels is on screen.
 *
 * WHAT
 * Holds the active mode (Scan / Review / Layers) and moves it to Review by
 * itself the moment a scan produces something to decide on.
 *
 * WHY
 * The sidebar used to render five dense cards at once, so the first viewport
 * asked the reviewer to read everything before doing anything, and the queue —
 * the panel they actually spend the session in — started below the fold. Showing
 * one mode at a time keeps the important thing at the top.
 *
 * The auto-switch matters because the queue arrives asynchronously: a reviewer
 * clicks Scan, watches the map, and 30 seconds later the results land. Making
 * them notice and click a tab first would be a step with no decision in it.
 * It fires on the empty → non-empty edge. While scanning, the scan handler
 * opens Review after a successful run so multi-square progress stays visible.
 *
 * Non-technical: the three tabs at the top of the left panel, and the rule that
 * jumps you to "Review" when the AI finishes finding buildings.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export const SIDEBAR_MODES = ["scan", "review", "layers"] as const;
export type SidebarMode = (typeof SIDEBAR_MODES)[number];

export interface UseSidebarModeResult {
  mode: SidebarMode;
  /** Set by a tab click; also cancels the pending auto-switch for this queue. */
  setMode: (mode: SidebarMode) => void;
}

export function useSidebarMode(queueLength: number, scanning = false): UseSidebarModeResult {
  const [mode, setModeState] = useState<SidebarMode>("scan");
  const hadQueue = useRef(queueLength > 0);

  useEffect(() => {
    const has = queueLength > 0;
    if (has && !hadQueue.current && !scanning) setModeState("review");
    hadQueue.current = has;
  }, [queueLength, scanning]);

  const setMode = useCallback((next: SidebarMode) => setModeState(next), []);

  return { mode, setMode };
}
