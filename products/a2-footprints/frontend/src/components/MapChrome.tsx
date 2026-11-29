/**
 * MapChrome — the overlays that float above the map, extracted from App.tsx.
 *
 * What: the "Tools ›" (left) / "Agent ›" (right) reopen chips on one row under
 * the zoom controls when panels are collapsed, the API-down and local-database
 * banners, and the
 * two mutually exclusive review affordances — a keyboard legend HUD on pointer
 * devices, large Accept/Reject buttons on touch.
 *
 * Why: these overlays sat inline above `<FootprintMap>` in App's render, between
 * sidebar markup and 45 map props, which made the map's own wiring hard to find.
 *
 * Fits: rendered by App inside `<main className="map-wrap">`, above the map.
 * Purely presentational — every piece of state and every action arrives as a
 * prop, so it can be reasoned about (and later tested) without the app around it.
 *
 * Non-technical: the buttons and status chips that sit on top of the map.
 */

import type { Decision } from "../types";

export interface MapChromeProps {
  /** Sidebar collapsed — show the "Tools ›" reopen button. */
  sidebarCollapsed: boolean;
  onShowSidebar: () => void;
  /** Agent panel collapsed — show the "Agent ›" reopen button. */
  agentPanelCollapsed?: boolean;
  onShowAgentPanel?: () => void;
  /** Review API unreachable on the last check. */
  apiDown: boolean;
  /** API is on a local copy, not the shared database; it refuses edits. */
  localDatabase?: boolean;
  onRetry: () => void;
  /** Review progress, for the floating HUD. */
  reviewedCount: number;
  queueLength: number;
  /** At least one item still needs a decision. */
  reviewActive: boolean;
  /** Coarse pointer — prefer big touch targets over the keyboard legend. */
  touchUi: boolean;
  /** True when the focused row is still undecided (enables the touch bar). */
  canDecideFocused: boolean;
  onDecideFocused: (decision: Decision) => void;
  /** Move to the next undecided item without judging this one. */
  onSkip: () => void;
  /** Reverse the last decision; disabled when there is nothing to reverse. */
  onUndo: () => void;
  canUndo: boolean;
}

export default function MapChrome({
  sidebarCollapsed,
  onShowSidebar,
  agentPanelCollapsed,
  onShowAgentPanel,
  apiDown,
  localDatabase = false,
  onRetry,
  reviewedCount,
  queueLength,
  reviewActive,
  touchUi,
  canDecideFocused,
  onDecideFocused,
  onSkip,
  onUndo,
  canUndo,
}: MapChromeProps) {
  const reviewing = queueLength > 0 && reviewActive;

  return (
    <>
      {(sidebarCollapsed || (agentPanelCollapsed && onShowAgentPanel)) && (
        <div className="map-reopen-bar" role="group" aria-label="Reopen panels">
          {sidebarCollapsed ? (
            <button
              type="button"
              className="map-reopen-chip"
              title="Show tools panel"
              aria-label="Show tools panel"
              onClick={onShowSidebar}
            >
              Tools ›
            </button>
          ) : (
            <span className="map-reopen-spacer" aria-hidden="true" />
          )}
          {agentPanelCollapsed && onShowAgentPanel ? (
            <button
              type="button"
              className="map-reopen-chip"
              title="Show AI agent panel"
              aria-label="Show AI agent panel"
              onClick={onShowAgentPanel}
            >
              Agent ›
            </button>
          ) : (
            <span className="map-reopen-spacer" aria-hidden="true" />
          )}
        </div>
      )}

      {apiDown && (
        <div className="api-banner" role="alert">
          Review API unreachable or database unavailable — start{" "}
          <code>npm run dev:api</code>, confirm <code>DATABASE_URL</code> in{" "}
          <code>.env</code> (Supabase Session pooler), then Retry.
          <button type="button" className="mini-btn" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}

      {!apiDown && localDatabase && (
        <div className="api-banner" role="alert">
          Edits are blocked for this local database copy. Start the app-owned
          database with <code>npm run db:start</code> and retry.
          <button type="button" className="mini-btn" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}

      {reviewing && !touchUi && (
        <div className="review-float" role="status">
          <div className="review-float-top">
            <strong>Reviewing</strong>
            <span>
              {reviewedCount}/{queueLength}
            </span>
          </div>
          <div className="keys-legend compact">
            <span><kbd>Y</kbd> accept</span>
            <span><kbd>N</kbd> reject</span>
            <span><kbd>Space</kbd> skip</span>
            <span><kbd>U</kbd> undo</span>
            <span><kbd>A</kbd> accept rest</span>
          </div>
        </div>
      )}

      {reviewing && touchUi && (
        <div className="review-touch-bar" role="group" aria-label="Review decision">
          <div className="touch-count" aria-hidden="true">
            {reviewedCount}/{queueLength}
          </div>
          <div className="touch-decide-row">
            <button
              type="button"
              className="touch-decide reject"
              disabled={!canDecideFocused}
              onClick={() => onDecideFocused("rejected")}
            >
              Reject
            </button>
            <button
              type="button"
              className="touch-decide accept"
              disabled={!canDecideFocused}
              onClick={() => onDecideFocused("confirmed")}
            >
              Accept
            </button>
          </div>
          <div className="touch-secondary-row">
            <button
              type="button"
              className="touch-secondary"
              disabled={!canDecideFocused}
              onClick={onSkip}
            >
              Skip
            </button>
            <button
              type="button"
              className="touch-secondary"
              disabled={!canUndo}
              onClick={onUndo}
            >
              Undo
            </button>
          </div>
        </div>
      )}

      <p className="sr-only" aria-live="polite">
        {reviewing ? `${reviewedCount} of ${queueLength} buildings reviewed.` : ""}
      </p>
    </>
  );
}
