import type { GridReviewSummary } from "../../lib/gridReviewApi";
import GridCellPicker from "./GridCellPicker";
/**
 * GridReviewPanel — controls for the 400 m land-section accuracy sweep.
 *
 * What: Loading/error hints, progress counts, a shortcut to the right-hand
 * section actions, and Remove mark / Next Unreviewed controls.
 *
 * Why: Nested under Layers so Grid Review Mode stays next to its layer toggle,
 * but lives in its own file so the grid UX can change without editing export UI.
 *
 * Fits: Driven entirely by `useGridReview` values passed from App / LayersExportPanel.
 *
 * Non-technical: the buttons for walking the island square-by-square and marking
 * each box done after you have checked it.
 */

export interface GridReviewPanelProps {
  loading: boolean;
  loadError: string | null;
  /** A failed Mark complete / Remove mark — shown above the buttons so the
   * reviewer can retry, unlike a load error which replaces the whole panel. */
  actionError: string | null;
  activeId: string | null;
  busy: boolean;
  summary: GridReviewSummary | null;
  sectionStatus: (cellId: string | null) => "pending" | "ai_reviewed" | "complete" | null;
  onOpenActions: () => void;
  onFocusCell: (cellId: string) => boolean;
  onUndoComplete: () => void;
  onNextUnreviewed: () => void;
  onNextFlagged: () => void;
}

export default function GridReviewPanel({
  loading,
  loadError,
  actionError,
  activeId,
  busy,
  summary,
  sectionStatus,
  onOpenActions,
  onFocusCell,
  onUndoComplete,
  onNextUnreviewed,
  onNextFlagged,
}: GridReviewPanelProps) {
  if (loading) {
    return (
      <div className="grid-review-panel">
        <p className="hint" style={{ margin: "8px 0 0" }}>
          Loading scanned cells…
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="grid-review-panel">
        <p className="hint" style={{ margin: "8px 0 0", color: "var(--danger)" }}>
          {loadError}
        </p>
      </div>
    );
  }

  return (
    <div className="grid-review-panel">
      <p className="hint" style={{ margin: "10px 0 8px" }}>
        {summary
          ? `${(summary.complete - (summary.ai_reviewed ?? 0)).toLocaleString()} green · ${(summary.ai_reviewed ?? 0).toLocaleString()} purple · ${summary.pending.toLocaleString()} pending · ${(summary.community_flagged ?? 0).toLocaleString()} yellow · ${(summary.community_reviewed ?? 0).toLocaleString()} blue` +
            (activeId ? ` · active ${activeId}` : "")
          : "Review scanned cells"}
      </p>
      {summary?.done || (summary && summary.pending === 0) ? (
        <p className="hint" style={{ margin: "0 0 8px", color: "var(--ok)" }}>
          {(summary?.ai_reviewed ?? 0) > 0
            ? `${summary!.ai_reviewed!.toLocaleString()} cells await human approval.`
            : "All scanned cells human approved."}
        </p>
      ) : null}
      {actionError && (
        <p
          className="hint"
          style={{ margin: "0 0 8px", color: "var(--danger)" }}
          role="status"
          aria-live="polite"
        >
          {actionError}
        </p>
      )}
      <GridCellPicker busy={busy} onFocus={onFocusCell} />
      <div className="grid-review-actions">
        <button type="button" className="btn btn-reset" onClick={onOpenActions}>
          Open section actions
        </button>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn-reset"
            disabled={!activeId || busy || sectionStatus(activeId) === "pending"}
            onClick={() => void onUndoComplete()}
          >
            Remove mark
          </button>
          <button
            type="button"
            className="btn btn-reset"
            disabled={busy || Boolean(summary?.done)}
            onClick={() => void onNextUnreviewed()}
          >
            Next Unreviewed
          </button>
          <button
            type="button"
            className="btn btn-reset"
            disabled={busy || (summary?.community_flagged ?? 0) === 0}
            onClick={onNextFlagged}
          >
            Next flagged
          </button>
        </div>
      </div>
    </div>
  );
}
