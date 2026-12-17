/**
 * CoveragePanel — how much of the island has actually been looked at.
 *
 * WHAT
 * Percent of Ann Arbor covered by at least one scan, the confirmed/pending/
 * rejected split, and how many confirmed buildings are absent from the Microsoft
 * footprint layer.
 *
 * WHY
 * The backend has computed `pct_scanned` and `candidate_missing` all along and
 * nothing displayed them, so the one question the project exists to answer —
 * "are we done, and how much did we find that the reference data missed?" —
 * could only be answered by reading the database. Those two numbers are the
 * study's headline result and the reviewer's sense of progress.
 *
 * The dash placeholder is meaningful: the fast polling endpoint deliberately
 * skips the expensive coverage union, so a value that has not been computed yet
 * is shown as unknown rather than as zero.
 *
 * Fits: Layers mode in the sidebar, fed by App's `detStats`.
 *
 * Non-technical: the progress card — how much of the island is done, and how
 * many buildings we found that the existing maps did not have.
 */

import type { DetectionStats } from "../../lib/detectionsApi";

export interface CoveragePanelProps {
  stats: DetectionStats | null;
  /** Ask the server for the full (non-light) stats, including coverage. */
  onRefresh: () => void;
  refreshing: boolean;
}

function num(n: number | null | undefined): string {
  return n == null ? "—" : n.toLocaleString();
}

export default function CoveragePanel({ stats, onRefresh, refreshing }: CoveragePanelProps) {
  const pct = stats?.pct_scanned ?? null;

  return (
    <section className="card">
      <div className="card-title">
        Coverage
        <span className="hud">{pct == null ? "—" : `${pct.toFixed(1)}%`}</span>
      </div>

      <div
        className="progress-track"
        role="progressbar"
        aria-label="Percent of the city area scanned"
        aria-valuenow={pct ?? undefined}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={pct == null ? "not yet calculated" : `${pct.toFixed(1)} percent scanned`}
      >
        <div className="progress-fill" style={{ width: `${pct ?? 0}%` }} />
      </div>

      <dl className="stat-grid">
        <div>
          <dt>Confirmed</dt>
          <dd>{num(stats?.confirmed)}</dd>
        </div>
        <div>
          <dt>Pending</dt>
          <dd>{num(stats?.pending)}</dd>
        </div>
        <div>
          <dt>Rejected</dt>
          <dd>{num(stats?.rejected)}</dd>
        </div>
        <div>
          <dt>Scans run</dt>
          <dd>{num(stats?.scans)}</dd>
        </div>
      </dl>

      <p className="hint" style={{ margin: "10px 0 0" }}>
        <strong>{num(stats?.candidate_missing)}</strong> confirmed buildings are missing from the
        Microsoft footprint layer.
      </p>

      {stats?.light !== false && (
        <button
          type="button"
          className="btn-link"
          disabled={refreshing}
          onClick={onRefresh}
          style={{ marginTop: 6 }}
        >
          {refreshing ? "Calculating…" : "Recalculate coverage"}
        </button>
      )}
    </section>
  );
}
