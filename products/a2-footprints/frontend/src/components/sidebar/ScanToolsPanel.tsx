import GridCellPicker from "./GridCellPicker";
/**
 * ScanToolsPanel — the map tools rail and their active-tool controls.
 *
 * What: Square / Multi / Paint / Point / Points / Select-cell / GPS tools plus the size slider,
 * placement lists, Scan/Erase/Save/Run buttons, and status hints for each tool.
 *
 * Why: ~300 lines of tool JSX lived inline in App.tsx; extracting it keeps App
 * as an orchestrator while giving the controls a consistent layout.
 *
 * Fits: Driven by `useScanTools` values/handlers passed from App. Presentational.
 *
 * Non-technical: the toolbox where you choose how to find buildings on the map.
 */

import { useState, type Dispatch, type SetStateAction } from "react";
import type { Feature } from "geojson";
import {
  SCAN_RADIUS_MAX,
  SCAN_RADIUS_MIN,
} from "../../config";
import { humanizeApiError } from "../../lib/apiClient";
import type { PaintLaterPoint } from "../../lib/paintLaterApi";
import type { MapTool, PlannedCircle, PlannedPoint } from "../../types";
import ConfirmDialog from "../ConfirmDialog";
import Icon from "../Icon";

const TOOLS: readonly (readonly [MapTool, string])[] = [
  ["single", "Square"],
  ["multi", "Multi"],
  ["paint", "Paint now"],
  ["paintlater", "Paint later"],
  ["click", "Point"],
  ["multipoint", "Points"],
  ["select", "Select"],
  ["point", "GPS"],
  ["circle", "Circle"],
] as const;
const TOOL_KEY_OFFSETS: Partial<Record<string, number>> = {
  ArrowRight: 1, ArrowLeft: -1, ArrowDown: 3, ArrowUp: -3,
};

export interface ScanToolsPanelProps {
  mapTool: MapTool;
  circleSelectionCount: number | null;
  multiMode: boolean;
  scanning: boolean;
  painting: boolean;
  merging: boolean;
  selectTool: (id: MapTool) => void;
  pickPoint: [number, number] | null;
  clearPickPoint: () => void;
  copyPickPoint: () => void;
  copiedMsg: string | null;
  eraseOnClick: boolean;
  setEraseOnClick: Dispatch<SetStateAction<boolean>>;
  multiPoints: PlannedPoint[];
  setMultiPoints: Dispatch<SetStateAction<PlannedPoint[]>>;
  runMultiPoints: () => void;
  paintLaterPoints: PaintLaterPoint[];
  removePaintLaterPin: (id: number) => void;
  runPaintLater: () => void;
  clearPaintState: () => void;
  paintMsg: string | null;
  paintPreview: Feature | null;
  savePaintPreview: () => void;
  scanRadius: number;
  setScanRadius: (n: number) => void;
  scanCenter: [number, number];
  plannedCircles: PlannedCircle[];
  setPlannedCircles: Dispatch<SetStateAction<PlannedCircle[]>>;
  handleScan: () => void;
  handleEraseCircle: () => void;
  handleMapUndo: () => void;
  canUndoMapAction: boolean;
  scanMsg: string | null;
  scanCount: number;
  downloadScanGeoJSON: () => void;
  gridReviewEnabled: boolean;
  gridReviewLoading: boolean;
  gridActionError: string | null;
  gridActiveId: string | null;
  gridBusy: boolean;
  gridSectionStatus: (cellId: string | null) => "pending" | "ai_reviewed" | "complete" | null;
  onOpenGridActions: () => void;
  onFocusGridSection: (cellId: string) => boolean;
  onUndoGridSectionComplete: () => void;
}

export default function ScanToolsPanel({
  mapTool,
  circleSelectionCount,
  multiMode,
  scanning,
  painting,
  merging,
  selectTool,
  pickPoint,
  clearPickPoint,
  copyPickPoint,
  copiedMsg,
  eraseOnClick,
  setEraseOnClick,
  multiPoints,
  setMultiPoints,
  runMultiPoints,
  paintLaterPoints,
  removePaintLaterPin,
  runPaintLater,
  clearPaintState,
  paintMsg,
  paintPreview,
  savePaintPreview,
  scanRadius,
  setScanRadius,
  scanCenter,
  plannedCircles,
  setPlannedCircles,
  handleScan,
  handleEraseCircle,
  handleMapUndo,
  canUndoMapAction,
  scanMsg,
  scanCount,
  downloadScanGeoJSON,
  gridReviewEnabled,
  gridReviewLoading,
  gridActionError,
  gridActiveId,
  gridBusy,
  gridSectionStatus,
  onOpenGridActions,
  onFocusGridSection,
  onUndoGridSectionComplete,
}: ScanToolsPanelProps) {
  // Circle erase is batch-reversible via Undo next to Erase; still confirm first.
  const [confirmErase, setConfirmErase] = useState(false);
  const eraseTargets = multiMode ? plannedCircles.length : 1;
  const activeGridStatus = gridSectionStatus(gridActiveId);
  // Collapse any leftover libpq / Supabase multi-IP dumps (also applied at the
  // API boundary — display-time is the last line of defense for stale state).
  const displayScanMsg = scanMsg ? humanizeApiError(scanMsg) : null;
  const queuedPaints = paintLaterPoints.filter((point) => point.status !== "done");

  function onRailKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const delta = TOOL_KEY_OFFSETS[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    const i = TOOLS.findIndex(([id]) => id === mapTool);
    const next = TOOLS[(i + delta + TOOLS.length) % TOOLS.length][0];
    selectTool(next);
    document.getElementById(`tool-${next}`)?.focus();
  }

  return (
    <section className="scan-tools" aria-labelledby="map-tools-heading">
      <h2 id="map-tools-heading">Map tools</h2>
      {/* A radio group, not tabs: exactly one tool is active and the controls
          below are that tool's settings rather than a swapped-in panel. Arrow
          keys move between tools so the whole rail costs one Tab stop. */}
      <div className="tool-rail" role="radiogroup" aria-labelledby="map-tools-heading" onKeyDown={onRailKeyDown}>
        {TOOLS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="radio"
            id={`tool-${id}`}
            aria-checked={mapTool === id}
            tabIndex={mapTool === id ? 0 : -1}
            className={`tool-rail-btn${mapTool === id ? " active" : ""}`}
            disabled={scanning || painting}
            onClick={() => selectTool(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="scan-tool-instruction">
        {mapTool === "point"
          ? "Click the map to drop a GPS point."
          : mapTool === "circle"
            ? "Drag a circle on the map, or click or tap its center and then its edge."
          : mapTool === "select"
            ? gridReviewEnabled
              ? "Click a footprint to edit it or choose a cell in the Ann Arbor review grid."
              : "Click a footprint to edit it. Shift+click to select multiple buildings."
          : mapTool === "click"
            ? "Click a building to select it. Shift+click to select multiple buildings."
          : mapTool === "multipoint"
            ? "Click roofs, then Run to save each as unconfirmed."
            : mapTool === "paint"
              ? "Click a missed roof to add it to Confirmed buildings."
              : mapTool === "paintlater"
                ? "Pin missing roofs, then run the queue to send them for approval."
                : multiMode
                  ? "Place squares on the map. They scan one at a time."
                  : "Place a square on the map, then scan or erase within it."}
      </p>
      {mapTool === "click" ? null : mapTool === "circle" ? (
        <>
          <p className="hint">Hold Shift to add to the selection. Press Escape to cancel drawing.</p>
          <p className="hint" role="status">
            {circleSelectionCount === 0 ? "No footprints selected. Try a different area."
              : circleSelectionCount !== null ? `${circleSelectionCount} selected` : ""}
          </p>
        </>
      ) : mapTool === "select" ? (gridReviewEnabled && (
        <>
          <div className="hint" style={{ margin: "0 0 8px" }}>
            Select a yellow, purple, or green cell to inspect or change its review status.
            Select one, inspect the imagery and buildings, then approve it as green
            below Edit footprints on the right.
          </div>
          <div className="coords mono">
            {gridReviewLoading
              ? "Loading grid…"
              : gridActiveId
                ? `${gridActiveId} · ${activeGridStatus === "ai_reviewed" ? "AI reviewed — awaiting your check" : activeGridStatus ?? "pending"}`
                : "No cell selected"}
          </div>
          {gridActionError && (
            <div className="hint" style={{ margin: "8px 0", color: "var(--danger)" }}>
              {gridActionError}
            </div>
          )}
          <GridCellPicker busy={gridBusy || gridReviewLoading} onFocus={onFocusGridSection} />
          <p className="hint">Yellow: pending · Purple: AI reviewed · Green: human approved</p>
          <button type="button" className="scan-action" onClick={onOpenGridActions}>Open section actions</button>
          <div className="btn-row">
            <button
              type="button"
              className="scan-action"
              disabled={!gridActiveId || gridBusy || activeGridStatus === "pending"}
              onClick={() => void onUndoGridSectionComplete()}
            >
              Remove mark
            </button>
          </div>
        </>
      )) : mapTool === "point" ? (
        <>
          <div className="coords mono">
            {pickPoint
              ? `${pickPoint[0].toFixed(6)}, ${pickPoint[1].toFixed(6)}`
              : "No point yet"}
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="scan-action scan-action-primary"
              disabled={!pickPoint}
              onClick={() => void copyPickPoint()}
            >
              {copiedMsg === "Copied" ? "Copied ✓" : "Copy GPS"}
            </button>
            <button
              type="button"
              className="scan-action"
              disabled={!pickPoint}
              onClick={() => clearPickPoint()}
            >
              Clear
            </button>
          </div>
          <div className="btn-row">
            <button
              type="button"
              className={`scan-action${eraseOnClick ? " scan-action-danger" : ""}`}
              disabled={merging}
              onClick={() => {
                setEraseOnClick((v) => {
                  if (!v) {
                    const ok = window.confirm(
                      "Enable erase-on-click? Clicking a footprint will reject it immediately."
                    );
                    if (!ok) return v;
                  }
                  return !v;
                });
              }}
            >
              {eraseOnClick ? "Erase on click: ON" : "Erase on click: OFF"}
            </button>
          </div>
          {eraseOnClick && (
            <div className="hint" style={{ margin: "8px 0 0" }}>
              Click a footprint to erase it.
            </div>
          )}
          {copiedMsg && copiedMsg !== "Copied" && (
            <div className="hint" style={{ margin: "8px 0 0" }}>{copiedMsg}</div>
          )}
        </>
      ) : mapTool === "multipoint" ? (
        <>
          {multiPoints.length > 0 && (
            <ul className="circle-list">
              {multiPoints.map((p, i) => (
                <li key={p.id}>
                  <span>
                    {String.fromCharCode(65 + (i % 26))} · {p.center[0].toFixed(5)},{" "}
                    {p.center[1].toFixed(5)}
                  </span>
                  <button
                    type="button"
                    className="mini-btn no"
                    disabled={painting}
                    aria-label={`Remove point ${i + 1}`}
                    title="Remove"
                    onClick={() => setMultiPoints((prev) => prev.filter((x) => x.id !== p.id))}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="hint" style={{ margin: "0 0 8px" }}>
            {multiPoints.length === 0
              ? "No points yet."
              : `${multiPoints.length} ready`}
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="scan-action scan-action-primary"
              disabled={multiPoints.length === 0 || painting}
              onClick={() => void runMultiPoints()}
            >
              {painting ? "Running…" : "Run"}
            </button>
            <button
              type="button"
              className="scan-action"
              disabled={multiPoints.length === 0 || painting}
              onClick={() => {
                setMultiPoints([]);
                clearPaintState();
              }}
            >
              Clear
            </button>
          </div>
          {paintMsg && mapTool === "multipoint" && (
            <div className="hint" style={{ margin: "8px 0 0" }}>{paintMsg}</div>
          )}
        </>
      ) : mapTool === "paintlater" ? (
        <>
          {queuedPaints.length > 0 && (
            <ul className="circle-list">
              {queuedPaints.map((point, i) => (
                <li key={point.id}>
                  <span>
                    {String.fromCharCode(65 + (i % 26))} · {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
                    {point.status === "failed" ? (
                      <><br />{point.error ? humanizeApiError(point.error) : "Paint failed. Run the queue to retry."}</>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    className="mini-btn no"
                    disabled={painting}
                    aria-label={`Remove queued paint point ${i + 1}`}
                    title="Remove"
                    onClick={() => removePaintLaterPin(point.id)}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          {queuedPaints.length > 0 && (
            <div className="hint" style={{ margin: "0 0 8px" }}>
              {queuedPaints.length} ready to run
            </div>
          )}
          <div className="btn-row">
            <button
              type="button"
              className="scan-action scan-action-primary"
              disabled={queuedPaints.length === 0 || painting || scanning || merging}
              onClick={runPaintLater}
            >
              {painting ? "Running…" : "Run queued paints"}
            </button>
          </div>
          {paintMsg && (
            <div className="hint" role="status" style={{ margin: "8px 0 0" }}>{paintMsg}</div>
          )}
        </>
      ) : mapTool === "paint" ? (
        <>
          {paintPreview && !painting && (
            <div className="btn-row">
              <button
                type="button"
                className="scan-action scan-action-primary"
                onClick={() => void savePaintPreview()}
              >
                Retry save to Confirmed buildings
              </button>
              <button
                type="button"
                className="scan-action"
                onClick={() => clearPaintState()}
              >
                Discard
              </button>
            </div>
          )}
          {paintMsg && (
            <div className="hint" style={{ margin: "8px 0 0" }}>{paintMsg}</div>
          )}
        </>
      ) : (
        <>
          <div className="scan-size">
            <label className="field-label" htmlFor="scan-size">
              <span>{multiMode && plannedCircles.length > 0 ? "Next square size" : "Square size"}</span>
              <b>{scanRadius * 2} × {scanRadius * 2} m</b>
            </label>
            <input
              id="scan-size"
              className="scan-size-range"
              type="range"
              min={SCAN_RADIUS_MIN}
              max={SCAN_RADIUS_MAX}
              step={50}
              value={scanRadius}
              disabled={scanning}
              onChange={(e) => setScanRadius(Number(e.target.value))}
            />
          </div>
          {multiMode ? (
            <>
              <div className="coords pill-meta">
                {plannedCircles.length === 0
                  ? "Click the map to place squares"
                  : `${plannedCircles.length} ready`}
              </div>
              {plannedCircles.length > 0 && (
                <ul className="circle-list">
                  {plannedCircles.map((c, i) => (
                    <li key={c.id}>
                      <span>
                        #{i + 1} · {c.radius} m · {c.center[0].toFixed(4)}, {c.center[1].toFixed(4)}
                      </span>
                      <button
                        type="button"
                        className="btn-link"
                        disabled={scanning}
                        onClick={() =>
                          setPlannedCircles((prev) => prev.filter((x) => x.id !== c.id))
                        }
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="btn-row">
                <button
                  className="scan-action scan-action-primary"
                  onClick={handleScan}
                  disabled={
                    scanning ||
                    merging ||
                    painting ||
                    plannedCircles.length === 0 ||
                    plannedCircles.every((c) => c.radius <= 0)
                  }
                >
                  {scanning
                    ? "Scanning…"
                    : `Scan ${plannedCircles.length || ""} square${plannedCircles.length === 1 ? "" : "s"}`}
                </button>
                <button
                  type="button"
                  className="scan-action scan-action-danger"
                  disabled={
                    scanning ||
                    merging ||
                    painting ||
                    plannedCircles.length === 0 ||
                    plannedCircles.every((c) => c.radius <= 0)
                  }
                  onClick={() => setConfirmErase(true)}
                >
                  {merging ? "Erasing…" : "Erase"}
                </button>
                <button
                  type="button"
                  className="scan-action"
                  disabled={!canUndoMapAction || scanning || merging || painting}
                  onClick={handleMapUndo}
                >
                  Undo
                </button>
              </div>
              {plannedCircles.length > 0 && (
                <button
                  className="scan-action"
                  style={{ marginTop: 8 }}
                  disabled={scanning || merging}
                  onClick={() => setPlannedCircles([])}
                >
                  Clear squares
                </button>
              )}
            </>
          ) : (
            <>
              <div className="scan-center">
                <span>Center</span>
                <span>{scanCenter[0].toFixed(4)}, {scanCenter[1].toFixed(4)}</span>
              </div>
              <div className="btn-row">
                <button
                  className="scan-action scan-action-primary"
                  onClick={handleScan}
                  disabled={scanning || merging || scanRadius <= 0}
                >
                  {scanning ? "Scanning…" : "Scan square"}
                </button>
                <button
                  type="button"
                  className="scan-action scan-action-danger"
                  disabled={scanning || merging || scanRadius <= 0}
                  onClick={() => setConfirmErase(true)}
                >
                  {merging ? "Erasing…" : "Erase"}
                </button>
                <button
                  type="button"
                  className="scan-action"
                  disabled={!canUndoMapAction || scanning || merging || painting}
                  onClick={handleMapUndo}
                >
                  Undo
                </button>
              </div>
            </>
          )}
          {/* Scans take ~30s and this line is the only progress signal, so it is
              announced instead of silently appearing. */}
          <div className="hint" style={{ margin: displayScanMsg ? "8px 0 0" : 0 }} role="status" aria-live="polite">
            {displayScanMsg}
          </div>
          {displayScanMsg &&
            /password authentication|database (password|connection)|could not connect to the database|DATABASE_URL/i.test(
              displayScanMsg,
            ) && (
              <div
                className="hint"
                role="alert"
                style={{
                  margin: "8px 0 0",
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "1px solid rgba(255, 107, 122, 0.45)",
                  background: "rgba(90, 20, 28, 0.55)",
                  color: "#ffc9cf",
                }}
              >
                Postgres rejected the review API credentials. Fix{" "}
                <code>DATABASE_URL</code> in the repo-root <code>.env</code> (Supabase{" "}
                <strong>Session pooler</strong> URI with username{" "}
                <code>postgres.&lt;project-ref&gt;</code>, URL-encoded password), restart{" "}
                <code>npm run dev:api</code>, then click Retry on the map banner.
              </div>
            )}
          {displayScanMsg &&
            /segmentation backend|unreachable|502|CV-Scan|ECONNREFUSED|Failed to fetch/i.test(
              displayScanMsg,
            ) && (
              <div
                className="hint"
                role="alert"
                style={{
                  margin: "8px 0 0",
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "1px solid rgba(255, 107, 122, 0.45)",
                  background: "rgba(90, 20, 28, 0.55)",
                  color: "#ffc9cf",
                }}
              >
                Check the SAM 3 worker and its local checkpoint in the SherpAI development terminal.
              </div>
            )}
          {scanCount > 0 && (
            <button type="button" className="btn-link primary" onClick={downloadScanGeoJSON}>
              <Icon name="download" /> Download footprints (GeoJSON)
            </button>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmErase}
        title={eraseTargets > 1 ? `Erase buildings in ${eraseTargets} squares?` : "Erase buildings in this square?"}
        body="Every footprint inside the placed square is rejected and disappears from the map. Use Undo next to Erase to restore the last erase (or scan) in one step."
        confirmLabel="Erase"
        destructive
        onCancel={() => setConfirmErase(false)}
        onConfirm={() => {
          setConfirmErase(false);
          handleEraseCircle();
        }}
      />
    </section>
  );
}
