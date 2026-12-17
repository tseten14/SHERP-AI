import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import type { Detection, DetectionResult } from "@/types/detection";

interface DetectionOverlayProps {
  imageUrl: string;
  result: DetectionResult;
  onReset: () => void;
  onUploadClick?: () => void;
  isProcessing?: boolean;
  satelliteMode?: boolean;
  /** True after Scan Map — exports include WGS84 lat/lng. */
  hasMapLinkedPoints?: boolean;
  onDownloadBuildingExport?: () => void;
  /** WGS84 GeoJSON polygons (footprints) — map bounds from scan, else pixel rings in properties. */
  onDownloadFootprintsExport?: () => void;
}

const DetectionOverlay = ({
  imageUrl,
  result,
  onReset,
  onUploadClick,
  isProcessing,
  satelliteMode,
  hasMapLinkedPoints,
  onDownloadBuildingExport,
  onDownloadFootprintsExport,
}: DetectionOverlayProps) => {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);

  const [showOverlay, setShowOverlay] = useState(true);
  const [showLabels, setShowLabels] = useState(false);

  const rawEngine = (result.engine as string | undefined) ?? "smp";
  const resultEngine: "smp" | "sam3" | "sam3.1" | "yolo" | "yolo_world" =
    rawEngine === "smp" || rawEngine === "unet"
      ? "smp"
      : rawEngine === "yolo" || rawEngine === "yolov9" || rawEngine === "yolo26"
        ? "yolo"
        : rawEngine === "yolo_world" || rawEngine === "yoloworld"
          ? "yolo_world"
          : rawEngine === "sam3.1"
            ? "sam3.1"
            : rawEngine === "sam3"
              ? "sam3"
              : "smp";

  const [threshold, setThreshold] = useState(0);
  const filteredDetections = useMemo(
    () => threshold === 0 ? result.detections :
      result.detections.filter(d => d.confidence >= threshold / 100),
    [result.detections, threshold],
  );
  const selected = filteredDetections.find(det => det.id === activeTooltip);

  const LABEL_COLORS: Record<string, string> = {
    Entrance: "hsl(150 80% 45%)",
    Building: "hsl(200 70% 50%)",
    Person: "hsl(210 90% 60%)",
    Car: "hsl(25 95% 55%)",
    Truck: "hsl(30 85% 50%)",
    Bus: "hsl(35 80% 50%)",
    Bicycle: "hsl(180 70% 50%)",
    Motorcycle: "hsl(20 90% 55%)",
    Road: "hsl(0 0% 55%)",
    Sidewalk: "hsl(35 30% 60%)",
    Grass: "hsl(95 60% 45%)",
    Tree: "hsl(120 60% 45%)",
    Vegetation: "hsl(130 70% 40%)",
    Sky: "hsl(210 80% 65%)",

    Pole: "hsl(40 30% 55%)",
    Bench: "hsl(270 50% 55%)",
    Sign: "hsl(50 70% 55%)",
    Chair: "hsl(280 60% 55%)",
    Couch: "hsl(290 50% 50%)",
    "Dining Table": "hsl(300 45% 50%)",
    "Potted Plant": "hsl(120 60% 45%)",
    "Trash can": "hsl(280 50% 55%)",
    Mailbox: "hsl(200 60% 50%)",
    Umbrella: "hsl(320 60% 55%)",
    Backpack: "hsl(230 50% 55%)",
    Boat: "hsl(195 80% 50%)",
    Bottle: "hsl(170 50% 50%)",
    Cup: "hsl(15 60% 55%)",
    Vase: "hsl(160 50% 50%)",
    Clock: "hsl(50 70% 50%)",
    Tv: "hsl(200 70% 50%)",
    Laptop: "hsl(205 65% 50%)",

    "Traffic light": "hsl(55 90% 50%)",
    "Traffic Light": "hsl(55 90% 50%)",
    "Stop Sign": "hsl(0 80% 55%)",
    "Fire hydrant": "hsl(0 70% 50%)",
    "Fire Hydrant": "hsl(0 70% 50%)",
    "Street light": "hsl(45 60% 55%)",
    "Parking Meter": "hsl(45 60% 50%)",
    Dog: "hsl(30 70% 55%)",
    Cat: "hsl(340 60% 55%)",
    Bird: "hsl(190 70% 50%)",
  };

  const getLabelColor = (label: string) => {
    const key = label.charAt(0).toUpperCase() + label.slice(1).toLowerCase();
    return LABEL_COLORS[key] ?? LABEL_COLORS[label] ?? "hsl(185 80% 50%)";
  };

  return (
    <div className="flex h-full min-h-[32rem] flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
        <h2 className="text-sm font-semibold">Image inspection</h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label className="flex min-h-8 items-center gap-2 text-xs">
          <input type="checkbox" checked={showOverlay} onChange={event => setShowOverlay(event.target.checked)} />
          Detection overlay
        </label>
        {!satelliteMode && <label className="flex min-h-8 items-center gap-2 text-xs"><input type="checkbox" checked={showLabels} onChange={event => setShowLabels(event.target.checked)} disabled={!showOverlay} /> Labels</label>}
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-border/70 bg-card/65 px-5 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1">
          <div className="flex items-center gap-2">
            <div className="h-2 w-2 rounded-full bg-success" />
            <span className="font-mono text-[11px] tracking-wide text-muted-foreground/90">
              {filteredDetections.length} detections
            </span>
            <span
              className="text-xs font-semibold text-foreground"
              title={
                resultEngine === "yolo"
                  ? "YOLO v9 (custom door weights, local .pt)"
                  : resultEngine === "yolo_world"
                    ? "YOLO v8-world (open-vocabulary door prompts)"
                    : resultEngine === "smp"
                      ? "SMP U-Net (custom building segmentation)"
                      : resultEngine === "sam3.1"
                        ? "SAM 3.1 (multiplex segmentation)"
                        : "SAM 3 (segmentation)"
              }
            >
              {resultEngine === "yolo"
                ? "YOLO v9"
                : resultEngine === "yolo_world"
                  ? "YOLO v8-world"
                  : resultEngine === "smp"
                    ? "SMP U-Net"
                    : resultEngine === "sam3.1"
                      ? "SAM 3.1"
                      : "SAM 3"}
            </span>
            {result.mock && (
              <span
                className="rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-wider text-destructive"
                title="Backend request failed — placeholder shapes only"
              >
                Mock
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] tracking-wide text-muted-foreground/80">
            {result.processing_time_s.toFixed(3)}s
          </span>
          <span className="font-mono text-[11px] tracking-wide text-muted-foreground/80">
            {result.image_width}×{result.image_height}px
          </span>
        </div>
        <div className="ml-auto flex flex-shrink-0 flex-wrap items-center justify-end gap-2 sm:gap-3">
          {onUploadClick && (
            <button
              type="button"
              onClick={onUploadClick}
              disabled={isProcessing}
              className="font-mono text-[11px] tracking-wide text-primary transition-colors hover:text-primary/80 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Upload different
            </button>
          )}
          <button
            onClick={onReset}
            className="font-mono text-[11px] tracking-wide text-primary transition-colors hover:text-primary/80"
          >
            ← New image
          </button>
        </div>
      </div>


      {result.detections.length > 0 && (
        <div className="border-b border-border px-4 py-2 text-xs">
          <label className="flex items-center gap-3">
            Min. score
            <input type="range" min={0} max={100} step={5}
              aria-label="Minimum model score" aria-valuetext={threshold + "%"}
              className="min-w-0 flex-1 accent-primary" value={threshold}
              onChange={event => { setThreshold(Number(event.target.value)); setActiveTooltip(null); }} />
            <span className="w-10 text-right font-mono">{threshold}%</span>
          </label>
          <p className="mt-1 text-muted-foreground" role="status">
            {filteredDetections.length} of {result.detections.length} shown
            {satelliteMode && " · Exports include all results"}
          </p>
        </div>
      )}
      {/* Image with overlays - SVG viewBox matches image so polygons stay within bounds */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden bg-background">
        <div className="relative h-full w-full">

          <img
            src={imageUrl}
            alt={satelliteMode ? "Satellite image under analysis" : "Facade image under analysis"}
            className="absolute inset-0 h-full w-full object-contain"
            onLoad={() => setImageLoaded(true)}
          />
          {imageLoaded && showOverlay && (
            <svg
              className="absolute inset-0 h-full w-full pointer-events-none [&>*]:pointer-events-auto"
              viewBox={`0 0 ${result.image_width} ${result.image_height}`}
              preserveAspectRatio="xMidYMid meet"
            >
              {satelliteMode
                ? filteredDetections.map((det) => {
                    if (!det.polygon || det.polygon.length < 3) return null;
                    const pts = det.polygon.map(([x, y]) => `${x},${y}`).join(" ");
                    return (
                      <polygon
                        key={det.id}
                        points={pts}
                        fill={selected?.id === det.id ? "hsla(47, 96%, 65%, 0.38)" : "hsla(47, 96%, 65%, 0.13)"}
                        stroke={selected?.id === det.id ? "white" : "hsl(47, 96%, 65%)"}
                        strokeWidth={selected?.id === det.id ? 2.75 : 1.25}
                        vectorEffect="non-scaling-stroke"
                        className="cursor-pointer"
                        onClick={() => setActiveTooltip(activeTooltip === det.id ? null : det.id)}
                      >
                        <title>{`${det.label} ${(det.confidence * 100).toFixed(1)}%`}</title>
                      </polygon>
                    );
                  })
                : filteredDetections.map((det) => (
                    <DetectionOutline
                      key={det.id}
                      detection={det}
                      color={getLabelColor(det.label)}
                      isActive={activeTooltip === det.id}
                      showLabel={showLabels || activeTooltip === det.id}
                      onToggle={() =>
                        setActiveTooltip(activeTooltip === det.id ? null : det.id)
                      }
                    />
                  ))}
            </svg>
          )}
        </div>
      </div>

      {/* Detection list — compact summary for satellite, scrollable list for street view */}
      <div className="shrink-0 border-t border-border/70 bg-card/55 px-4 py-2 sm:px-5 sm:py-2.5">
        {satelliteMode ? (
          result.detections.length > 0 && onDownloadBuildingExport ? (
            <div className="flex flex-wrap items-center gap-2">
              <label className="grid gap-1 text-xs">Inspect prediction
                <select value={activeTooltip ?? ""} onChange={event => setActiveTooltip(event.target.value || null)}
                  className="rounded border border-border bg-background p-1.5">
                  <option value="">Choose a feature</option>
                  {filteredDetections.map(det => <option key={det.id} value={det.id}>{det.label} · {det.id}</option>)}
                </select>
              </label>
              {selected && <p className="text-xs" aria-live="polite">
                Model score {(selected.confidence * 100).toFixed(1)}% · bounds ({selected.bbox.xmin.toFixed(0)}, {selected.bbox.ymin.toFixed(0)}) to ({selected.bbox.xmax.toFixed(0)}, {selected.bbox.ymax.toFixed(0)}) px
              </p>}
              <button
                type="button"
                onClick={() => onDownloadBuildingExport()}
                disabled={isProcessing}
                className="inline-flex items-center gap-1.5 rounded-md border border-primary/50 bg-primary/10 px-3 py-1.5 font-mono text-[11px] font-medium text-primary transition-colors hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                {hasMapLinkedPoints ? "WGS84 points" : "Pixel centers"}
              </button>
              {onDownloadFootprintsExport ? (
                <button
                  type="button"
                  onClick={() => onDownloadFootprintsExport()}
                  disabled={isProcessing}
                  className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/45 bg-amber-500/10 px-3 py-1.5 font-mono text-[11px] font-medium text-primary transition-colors hover:bg-amber-500/15 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  {hasMapLinkedPoints ? "WGS84 footprints" : "Pixel footprints"}
                </button>
              ) : null}
            </div>
          ) : <p className="text-sm text-muted-foreground">No buildings detected. Try a closer image.</p>
        ) : filteredDetections.length > 0 ? (
          <>
          <p className="mb-2 text-xs font-semibold text-muted-foreground">Select a detection to inspect its model score</p>
          <div className="flex max-h-28 flex-wrap gap-2.5 overflow-y-auto pr-1">
            {filteredDetections.map((det) => (
              <button
                key={det.id}
                aria-pressed={activeTooltip === det.id}
                onClick={() => setActiveTooltip(activeTooltip === det.id ? null : det.id)}
                className={`group flex items-center gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] tracking-wide transition-all ${
                  activeTooltip === det.id
                    ? "border-primary/60 bg-primary/10 text-primary "
                    : "border-border/70 bg-background/10 text-muted-foreground hover:border-primary/40 hover:bg-muted/30"
                }`}
              >
                <div
                  className="h-1.5 w-1.5 rounded-full "
                  style={{ background: getLabelColor(det.label) }}
                />
                {det.label}
                <span className="text-[10px] opacity-70">
                  {(det.confidence * 100).toFixed(1)}%
                </span>
              </button>
            ))}
          </div>
          </>
        ) : <p className="text-sm text-muted-foreground">{threshold ? "Lower the minimum score to see results." : "No detections returned."}</p>}
      </div>
    </div>
  );
};

function DetectionOutline({
  detection,
  color,
  isActive,
  showLabel,
  onToggle,
}: {
  detection: Detection;
  color: string;
  isActive: boolean;
  showLabel: boolean;
  onToggle: () => void;
}) {
  const { bbox, polygon } = detection;
  const tooltipText = `${detection.label} ${(detection.confidence * 100).toFixed(1)}%`;

  if (polygon && polygon.length >= 3) {
    const pointsStr = polygon.map(([x, y]) => `${x},${y}`).join(" ");
    return (
      <g
        className="cursor-pointer"
        onClick={onToggle}
        style={{ opacity: isActive ? 1 : 0.9 }}
      >
        <title>{tooltipText}</title>
        <polygon
          points={pointsStr}
          fill="none"
          stroke={color}
          strokeWidth={isActive ? 3 : 1.5}
          vectorEffect="non-scaling-stroke"
        />
        {showLabel && <foreignObject
          x={bbox.xmin}
          y={Math.max(0, bbox.ymin - 24)}
          width={120}
          height={24}
          className="overflow-visible"
        >
          <div
            className="flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 font-mono text-[10px] font-semibold pointer-events-none"
            style={{
              background: color,
              color: "hsl(220 20% 6%)",
            }}
          >
            {detection.label}
          </div>
        </foreignObject>}
      </g>
    );
  }

  const x = bbox.xmin;
  const y = bbox.ymin;
  const width = bbox.xmax - bbox.xmin;
  const height = bbox.ymax - bbox.ymin;

  return (
    <g className="cursor-pointer" onClick={onToggle}>
      <title>{tooltipText}</title>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        fill="none"
        stroke={color}
        strokeWidth={isActive ? 3 : 1.5}
          vectorEffect="non-scaling-stroke"
        rx={2}
      />
      {showLabel && <foreignObject x={x} y={Math.max(0, y - 24)} width={120} height={24} className="overflow-visible">
        <div
          className="flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 font-mono text-[10px] font-semibold pointer-events-none"
          style={{ background: color, color: "hsl(220 20% 6%)" }}
        >
          {detection.label}
        </div>
      </foreignObject>}
    </g>
  );
}

export default DetectionOverlay;
