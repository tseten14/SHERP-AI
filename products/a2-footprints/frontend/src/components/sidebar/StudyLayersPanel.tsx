import type { CityProgress } from "../../hooks/useCityScanProgress";

interface StudyLayersPanelProps {
  progress: CityProgress | null;
  onRefresh: () => void;
  scanBusy: boolean;
  gridScanning: boolean;
  onScanGrid: () => void;
}

export default function StudyLayersPanel({ progress, onRefresh, scanBusy, gridScanning, onScanGrid }: StudyLayersPanelProps) {
  return (
    <section className="card">
      <h2 className="card-title">Ann Arbor study grid</h2>
      {progress?.total ? (
        <>
          <progress aria-label="Percent of Ann Arbor city cells scanned" max={100} value={progress.percent} style={{ width: "100%" }} />
          <p className="hint">{progress.scanned.toLocaleString()} of {progress.total.toLocaleString()} cells scanned ({progress.percent}%).</p>
          {progress.failed > 0 && <p className="hint">{progress.failed} cells can be retried.</p>}
        </>
      ) : <p className="hint">No city grid is available yet.</p>}
      <button className="btn-link" type="button" onClick={onRefresh}>Refresh city coverage</button>
      {progress && (progress.scanned < progress.total || progress.failed > 0) && (
        <button type="button" className="btn" disabled={scanBusy} onClick={onScanGrid}>
          {gridScanning ? "Scanning grid…" : "Scan remaining Ann Arbor cells"}
        </button>
      )}
    </section>
  );
}
