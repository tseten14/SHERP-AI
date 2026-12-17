/**
 * ReviewQueuePanel — the post-scan accept/reject list, extracted from App.tsx.
 *
 * What: progress bar, the windowed row list
 * with per-row ✓/✕, the Accept all / Reject all batch buttons, and Undo.
 *
 * Why: this was ~145 lines of JSX inline in App's render. It is also the surface
 * the reviewer looks at most, so it deserves to be findable in one file.
 *
 * Fits: rendered by App inside the sidebar, driven entirely by `useReviewQueue`.
 * Presentational — it holds no state of its own; row windowing comes from the
 * unit-tested `visibleQueueRows` in `lib/reviewQueue.ts`.
 *
 * Class names are unchanged from the original markup so the existing stylesheet
 * applies as-is.
 *
 * Non-technical: the list where you accept or reject each building the AI found.
 */

import { useEffect, useMemo, useState, type MutableRefObject } from "react";
import { SCAN_COLOR, STATUS_COLORS } from "../../config";
import {
  fetchDetectionHistory,
  type DetectionEventRow,
} from "../../lib/detectionsApi";
import { visibleQueueRows } from "../../lib/reviewQueue";
import type { Decision, DecisionMap, QueueRow } from "../../types";
import ConfirmDialog from "../ConfirmDialog";

export interface ReviewQueuePanelProps {
  queue: QueueRow[];
  qIndex: number;
  decisions: DecisionMap;
  reviewedCount: number;
  /** At least one row still needs a decision — gates the batch buttons. */
  reviewActive: boolean;
  historyLength: number;
  /** Attached to the focused row so it scrolls into view. */
  focusedRowRef: MutableRefObject<HTMLDivElement | null>;
  focusRow: (i: number) => void;
  decideRow: (row: QueueRow, decision: Decision) => void;
  decideAllRemaining: (decision: Decision) => void;
  undo: () => void;
}

export default function ReviewQueuePanel({
  queue,
  qIndex,
  decisions,
  reviewedCount,
  reviewActive,
  historyLength,
  focusedRowRef,
  focusRow,
  decideRow,
  decideAllRemaining,
  undo,
}: ReviewQueuePanelProps) {
  // Batch decisions touch every remaining row at once and are the one action in
  // this panel a mis-click cannot be walked back from row by row.
  const [pendingBatch, setPendingBatch] = useState<Decision | null>(null);
  const [historyOpenId, setHistoryOpenId] = useState<number | null>(null);
  const [historyEvents, setHistoryEvents] = useState<DetectionEventRow[] | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [flashById, setFlashById] = useState<Record<number, Decision>>({});

  useEffect(() => {
    if (historyOpenId == null) {
      setHistoryEvents(null);
      return;
    }
    let cancelled = false;
    setHistoryBusy(true);
    void fetchDetectionHistory(historyOpenId).then((res) => {
      if (cancelled) return;
      setHistoryEvents(res?.events ?? []);
      setHistoryBusy(false);
    });
    return () => {
      cancelled = true;
    };
  }, [historyOpenId]);

  function flashAndDecide(row: QueueRow, decision: Decision) {
    setFlashById((prev) => ({ ...prev, [row.id]: decision }));
    window.setTimeout(() => {
      setFlashById((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
    }, 450);
    decideRow(row, decision);
  }

  const [pendingOnly, setPendingOnly] = useState(false);
  // Keep stable full-queue indices when the visible review window is filtered.
  const indexById = useMemo(() => new Map(queue.map((row, i) => [row.id, i])), [queue]);
  const { rows, windowed } = useMemo(
    () => visibleQueueRows(queue, qIndex, decisions, pendingOnly),
    [queue, qIndex, decisions, pendingOnly],
  );
  if (!queue.length) return null;
  const remaining = queue.length - reviewedCount;

  return (
    <>
    {queue.length > 0 && (
    <section className="card accent">
      <div className="card-title">
        <span className="dot" style={{ background: SCAN_COLOR }} />
        Review unconfirmed
        <span className="hud">
          {reviewedCount} / {queue.length}
        </span>
      </div>

      <div
        className="progress-track"
        role="progressbar"
        aria-label="Review progress"
        aria-valuenow={reviewedCount}
        aria-valuemin={0}
        aria-valuemax={queue.length}
        aria-valuetext={`${reviewedCount} of ${queue.length} reviewed`}
      >
        <div
          className="progress-fill"
          style={{ width: `${queue.length ? (reviewedCount / queue.length) * 100 : 0}%` }}
        />
      </div>

      <label className="review-pending-toggle">
        <input type="checkbox" checked={pendingOnly} onChange={e => setPendingOnly(e.target.checked)} />
        Pending only
        <span aria-live="polite">{remaining} remaining</span>
      </label>
      <div className="review-list">
        {!rows.length && <p role="status">All footprints reviewed. Clear the filter to see decisions.</p>}
        {windowed && (
          <div className="hint" style={{ margin: "0 0 8px" }}>
            Showing focused window of {rows.length} / {pendingOnly ? remaining : queue.length} rows (use Y/N/Space or
            click the map).
          </div>
        )}
        {rows.map((row) => {
          const i = indexById.get(row.id)!;
          const decisionOf = decisions[row.id];
          const flash = flashById[row.id];
          const isFocused = i === qIndex && !decisionOf;
          const detail = [
            row.confidence != null ? `confidence ${row.confidence.toFixed(2)}` : null,
            row.area_m2 != null ? `${Math.round(row.area_m2)} square metres` : null,
          ]
            .filter(Boolean)
            .join(", ");
          return (
            <div key={row.id}>
              <div
                ref={isFocused ? focusedRowRef : undefined}
                className={`review-row${isFocused ? " focused" : ""}${decisionOf ? " done" : ""}${
                  flash === "confirmed" ? " flash-ok" : flash === "rejected" ? " flash-no" : ""
                }`}
              >
                {/* A real button so the row can be reached and activated without a
                    mouse; the ✓/✕ stay siblings rather than nested controls. */}
                <button
                  type="button"
                  className="review-row-select"
                  aria-current={isFocused ? "true" : undefined}
                  aria-label={`Building ${row.id}${detail ? `, ${detail}` : ""}${
                    decisionOf ? `, ${decisionOf}` : ""
                  }`}
                  onClick={() => focusRow(i)}
                >
                  <span
                    className="swatch"
                    style={{ background: decisionOf ? STATUS_COLORS[decisionOf] : SCAN_COLOR }}
                  />
                  <span className="meta">
                    #{row.id}
                    {row.confidence != null && ` · ${row.confidence.toFixed(2)}`}
                    {row.area_m2 != null && ` · ${Math.round(row.area_m2)} m²`}
                  </span>
                </button>
                <span className="row-btns">
                  <button
                    type="button"
                    className="mini-btn"
                    title="Audit history"
                    aria-label={`History for building ${row.id}`}
                    aria-expanded={historyOpenId === row.id}
                    onClick={() =>
                      setHistoryOpenId((cur) => (cur === row.id ? null : row.id))
                    }
                  >
                    H
                  </button>
                  {decisionOf ? (
                    <span className="row-decision" style={{ color: STATUS_COLORS[decisionOf] }}>
                      {decisionOf === "confirmed" ? "✓" : "✕"}
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="mini-btn ok"
                        title="Accept"
                        aria-label={`Accept building ${row.id}`}
                        onClick={() => flashAndDecide(row, "confirmed")}
                      >
                        ✓
                      </button>
                      <button
                        type="button"
                        className="mini-btn no"
                        title="Reject"
                        aria-label={`Reject building ${row.id}`}
                        onClick={() => flashAndDecide(row, "rejected")}
                      >
                        ✕
                      </button>
                    </>
                  )}
                </span>
              </div>
              {historyOpenId === row.id && (
                <div className="review-history-drawer" role="region" aria-label={`History for #${row.id}`}>
                  {historyBusy && (
                    <p className="hint">
                      <span className="loading-pulse inline" aria-hidden="true" />
                      Loading history…
                    </p>
                  )}
                  {!historyBusy && historyEvents && historyEvents.length === 0 && (
                    <p className="hint">No events yet for this detection.</p>
                  )}
                  {!historyBusy &&
                    historyEvents?.map((ev) => (
                      <div key={ev.id} className="hint" style={{ margin: "4px 0" }}>
                        {ev.created_at ? new Date(ev.created_at).toLocaleString() : "?"} ·{" "}
                        <strong>{ev.action}</strong>{" "}
                        {ev.from_status ?? "—"}→{ev.to_status ?? "—"} · {ev.actor}
                        {ev.reason ? ` · ${ev.reason}` : ""}
                      </div>
                    ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="btn-row">
        <button
          type="button"
          className="btn btn-confirm"
          disabled={!reviewActive}
          onClick={() => setPendingBatch("confirmed")}
        >
          Accept all
        </button>
        <button
          type="button"
          className="btn btn-reject"
          disabled={!reviewActive}
          onClick={() => setPendingBatch("rejected")}
        >
          Reject all
        </button>
      </div>

      {historyLength > 0 && (
        <button type="button" className="btn-link" onClick={undo}>
          ↩ Undo last decision
        </button>
      )}

      <ConfirmDialog
        open={pendingBatch !== null}
        title={pendingBatch === "rejected" ? "Reject every remaining building?" : "Accept every remaining building?"}
        body={
          `This applies to all ${remaining.toLocaleString()} undecided ${
            remaining === 1 ? "building" : "buildings"
          } in the queue at once. Undo reverses the whole batch, but only until you scan again.`
        }
        confirmLabel={pendingBatch === "rejected" ? "Reject all" : "Accept all"}
        destructive={pendingBatch === "rejected"}
        onCancel={() => setPendingBatch(null)}
        onConfirm={() => {
          const decision = pendingBatch;
          setPendingBatch(null);
          if (decision) decideAllRemaining(decision);
        }}
      />
    </section>
    )}
    </>
  );
}
