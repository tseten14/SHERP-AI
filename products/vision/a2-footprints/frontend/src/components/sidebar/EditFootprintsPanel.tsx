/**
 * EditFootprintsPanel — merge/delete UI for shift-selected footprints.
 *
 * What: Shows selected detection ids and Merge / Delete / Clear actions.
 *
 * Why: Appears in the opt-in right-hand editor; keeping it out of App
 * avoids nesting another ~40-line card in the orchestrator.
 *
 * Fits: App computes `mergeSelectionMeta` and owns mergeIds / API handlers.
 *
 * Non-technical: enable Edit footprints on the left, then click buildings
 * (or shift-click several) to combine or remove them from the right panel.
 */

import { useMemo, useState } from "react";
import type { Feature } from "geojson";
import { footprintMetrics } from "../../lib/footprintMetrics";
import ConfirmDialog from "../ConfirmDialog";

export interface EditFootprintsPanelProps {
  feature?: Feature;
  mergeIds: number[];
  canMerge: boolean;
  status: string | null;
  merging: boolean;
  onMerge: () => void;
  onDelete: () => void;
  onClear: () => void;
}

export default function EditFootprintsPanel({
  feature,
  mergeIds,
  canMerge,
  status,
  merging,
  onMerge,
  onDelete,
  onClear,
}: EditFootprintsPanelProps) {
  // Delete rejects the whole selection at once — the one action here that
  // removes work rather than reshaping it.
  const [confirmDelete, setConfirmDelete] = useState(false);

  const metrics = useMemo(() => feature?.geometry ? footprintMetrics(feature.geometry) : null, [feature]);
  const source = feature?.properties?.source || feature?.properties?.model;

  return (
    <section className="card accent">
      <div className="card-title">
        <span className="dot" style={{ background: "#ffffff" }} />
        Edit footprints
      </div>
      <p className="hint">
        Shift+click to add/remove, or use the Circle tool to select a cluster.
        Shift while releasing the circle adds. Merge needs 2+ of the same status.
      </p>
      <div className="sel-meta">
        {mergeIds.length > 0
          ? `Selected: ${mergeIds.map((id) => `#${id}`).join(", ")}`
          : "Click a building on the map to start editing."}
        {status && ` · ${status}`}
      </div>
      {feature && <details className="footprint-measures">
        <summary>Inspect footprint geometry</summary>
        {metrics ? <>
          <dl>
            <dt>Plan area</dt><dd>{Math.round(metrics.area).toLocaleString()} m²</dd>
            <dt>Boundary length</dt><dd>{Math.round(metrics.perimeter).toLocaleString()} m</dd>
            <dt>Polygon parts / holes</dt><dd>{metrics.parts} / {metrics.holes}</dd>
            <dt>Recorded source</dt><dd>{typeof source === "string" ? source : "Unavailable"}</dd>
          </dl>
          <p className="hint">Computed from mapped WGS 84 rings. Area excludes holes. Boundary length includes them.</p>
        </> : <p className="hint">Measurements require closed polygon rings with valid geographic coordinates.</p>}
      </details>}
      <div className="btn-row">
        <button
          className="btn btn-confirm"
          disabled={!canMerge || merging}
          onClick={() => void onMerge()}
        >
          {merging ? "Working…" : mergeIds.length < 2 ? "Select 2+ to merge" : `Merge ${mergeIds.length} into one`}
        </button>
        <button
          type="button"
          className="btn btn-reject"
          disabled={merging || mergeIds.length === 0}
          onClick={() => setConfirmDelete(true)}
        >
          Delete
        </button>
      </div>
      <button type="button" className="btn btn-reset" style={{ marginTop: 8 }} disabled={merging || mergeIds.length === 0} onClick={onClear}>
        Clear selection
      </button>

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${mergeIds.length} selected ${mergeIds.length === 1 ? "footprint" : "footprints"}?`}
        body={`${mergeIds.map((id) => `#${id}`).join(", ")} will be rejected and removed from the map. The rejection is recorded, so each one can be restored individually later.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          onDelete();
        }}
      />
    </section>
  );
}
