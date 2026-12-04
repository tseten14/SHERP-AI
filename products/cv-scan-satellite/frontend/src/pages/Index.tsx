import { useState, useCallback, useEffect, useRef, type RefObject } from "react";
import { Upload, Building2, DoorOpen, ScanSearch, Boxes } from "lucide-react";
import { captureMapTiles } from "@/lib/captureMapTiles";
import MapPanel from "@/components/MapPanel";
import ScreenshotDock from "@/components/ScreenshotDock";
import type { MapPanelHandle } from "@/components/MapPanel";
import DetectionOverlay from "@/components/DetectionOverlay";
import { runBackendDetection } from "@/lib/backendDetection";
import type { MapPin as MapPinType, DetectionResult, DetectionEngineId } from "@/types/detection";
import type { MapScanBounds } from "@/lib/satelliteScanMarkers";
import { mergedBuildingCentersToMapPoints, usableMapBounds } from "@/lib/satelliteScanMarkers";
import { mergeSatelliteDetectionsOnePerBuilding } from "@/lib/satelliteBuildingDedupe";
import {
  buildBuildingsGeoJSON,
  buildBuildingsGeoJSONPixels,
  buildBuildingsFootprintsGeoJSON,
  buildBuildingsFootprintsGeoJSONPixels,
  downloadJsonFile,
} from "@/lib/exportBuildingPoints";

type DetectionMode = "streetview" | "satellite";
const imageFormats = ["image/jpeg", "image/png", "image/webp"];
const maxImageBytes = 25_000_000;
const engineNames: Record<DetectionEngineId, string> = {
  smp: "SMP U-Net",
  sam3: "SAM 3",
  yolo: "YOLO v9",
  yolo_world: "YOLO v8-world",
};

const Index = () => {
  const [selectedPin, setSelectedPin] = useState<MapPinType | null>(null);
  const [buildingMapMarkers, setBuildingMapMarkers] = useState<Array<{ lat: number; lng: number }>>(
    [],
  );
  /** Bounds at satellite Scan Map capture — needed to project footprint rings, not just centers. */
  const [buildingMapBounds, setBuildingMapBounds] = useState<MapScanBounds | null>(null);
  const [comparisonActive, setComparisonActive] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [preparation, setPreparation] = useState("");
  const controlsLocked = isProcessing || Boolean(preparation) || comparisonActive;
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [detectionResult, setDetectionResult] = useState<DetectionResult | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [detectionMode, setDetectionMode] = useState<DetectionMode>("streetview");
  const [detectionEngine, setDetectionEngine] = useState<DetectionEngineId>("sam3");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const detectionInProgress = useRef(false);
  const lastInput = useRef<{ file: File; mode: DetectionMode; bounds?: MapScanBounds | null }>();
  const mapPanelRef = useRef<MapPanelHandle>(null);
  const [screenshotDrag, setScreenshotDrag] = useState(false);

  const runDetectionOnFile = useCallback(
    async (file: File, mode?: DetectionMode, scanMapBounds?: MapScanBounds | null) => {
    if (detectionInProgress.current) return;
    if (!imageFormats.includes(file.type)) {
      setStatusMessage("Choose a JPEG, PNG or WebP image.");
      return;
    }
    if (!file.size) {
      setStatusMessage("The image file is empty. Choose another image.");
      return;
    }
    if (file.size > maxImageBytes) {
      setStatusMessage("The image exceeds 25 MB. Choose a smaller image.");
      return;
    }

    detectionInProgress.current = true;
    const activeMode = mode ?? detectionMode;
    lastInput.current = { file, mode: activeMode, bounds: scanMapBounds };
    setDetectionMode(activeMode);
    // Clear previous building dots; satellite map scans will repopulate after inference.
    setBuildingMapMarkers([]);
    setBuildingMapBounds(null);
    setIsProcessing(true);
    setImageUrl((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return null;
    });
    setDetectionResult(null);
    setStatusMessage("");

    try {
      const url = URL.createObjectURL(file);
      setImageUrl(url);
      const result = await runBackendDetection(file, activeMode, detectionEngine);
      if (result) {
        setDetectionResult(result);
        if (!result.mock) setStatusMessage("");
        if (activeMode === "satellite" && usableMapBounds(scanMapBounds)) {
          const merged = mergeSatelliteDetectionsOnePerBuilding(
            result.detections,
            result.image_width,
            result.image_height,
          );
          setBuildingMapBounds(scanMapBounds);
          setBuildingMapMarkers(
            mergedBuildingCentersToMapPoints(merged, scanMapBounds, result.image_width, result.image_height),
          );
        }
      } else {
        setDetectionResult(null);
      }
    } catch (err) {
      console.error("Detection failed:", err);
      const msg = err instanceof Error ? err.message : "Detection failed";
      setStatusMessage(msg);
      setDetectionResult(null);
    } finally {
      detectionInProgress.current = false;
      setIsProcessing(false);
    }
  },
  [detectionMode, detectionEngine],
  );

  const handleReset = useCallback(() => {
    lastInput.current = undefined;
    setImageUrl((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return null;
    });
    setDetectionResult(null);
    setStatusMessage("");
    setBuildingMapMarkers([]);
    setBuildingMapBounds(null);
  }, []);

  const handleDownloadBuildingExport = useCallback(() => {
    if (!detectionResult || detectionMode !== "satellite") return;
    const merged = mergeSatelliteDetectionsOnePerBuilding(
      detectionResult.detections,
      detectionResult.image_width,
      detectionResult.image_height,
    );
    const meta = {
      image_width: detectionResult.image_width,
      image_height: detectionResult.image_height,
      processing_time_s: detectionResult.processing_time_s,
      engine: detectionResult.engine,
    };
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const hasMapPoints =
      buildingMapMarkers.length > 0 && buildingMapMarkers.length === merged.length;
    const data = hasMapPoints
      ? buildBuildingsGeoJSON(merged, buildingMapMarkers, meta, {
          crs: "EPSG:4326",
          note: "WGS84 from Scan Map capture. One Point per merged building; coordinates are [longitude, latitude].",
        })
      : buildBuildingsGeoJSONPixels(merged, meta);
    downloadJsonFile(
      hasMapPoints ? `building-points-wgs84-${stamp}.geojson` : `building-points-pixels-${stamp}.geojson`,
      data,
      "application/geo+json",
    );
  }, [detectionResult, buildingMapMarkers, detectionMode]);

  const handleDownloadFootprintsExport = useCallback(() => {
    if (!detectionResult || detectionMode !== "satellite") return;
    const merged = mergeSatelliteDetectionsOnePerBuilding(
      detectionResult.detections,
      detectionResult.image_width,
      detectionResult.image_height,
    );
    const meta = {
      image_width: detectionResult.image_width,
      image_height: detectionResult.image_height,
      processing_time_s: detectionResult.processing_time_s,
      engine: detectionResult.engine,
    };
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

    if (buildingMapBounds) {
      const data = buildBuildingsFootprintsGeoJSON(merged, buildingMapBounds, meta, {
        crs: "EPSG:4326",
        note: "Predicted footprints from a north-up Web Mercator map capture. Positional accuracy depends on imagery and model error.",
      });
      downloadJsonFile(`building-footprints-wgs84-${stamp}.geojson`, data, "application/geo+json");
      return;
    }

    const data = buildBuildingsFootprintsGeoJSONPixels(merged, meta);
    downloadJsonFile(`building-footprints-pixels-${stamp}.geojson`, data, "application/geo+json");
  }, [detectionResult, detectionMode, buildingMapBounds]);

  const handlePaste = useCallback(
    (e: ClipboardEvent) => {
      if (controlsLocked) return;
      const item = Array.from(e.clipboardData?.items ?? []).find((i) =>
        i.type.startsWith("image/")
      );
      if (!item) return;
      e.preventDefault();
      const file = item.getAsFile();
      if (!file) return;
      void runDetectionOnFile(file);
    },
    [runDetectionOnFile, controlsLocked]
  );

  useEffect(() => {
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [handlePaste]);

  useEffect(() => {
    let depth = 0;
    const hasImage = (event: DragEvent) =>
      [...(event.dataTransfer?.types ?? [])].some(
        (t) => t === "Files" || t.startsWith("image/"),
      );

    const onEnter = (event: DragEvent) => {
      if (controlsLocked || !hasImage(event)) return;
      depth += 1;
      setScreenshotDrag(true);
    };
    const onLeave = (event: DragEvent) => {
      if (!hasImage(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setScreenshotDrag(false);
    };
    const onOver = (event: DragEvent) => {
      if (hasImage(event)) event.preventDefault();
    };
    const onDrop = (event: DragEvent) => {
      depth = 0;
      setScreenshotDrag(false);
      const files = [...(event.dataTransfer?.files ?? [])];
      const file = files.find((item) => imageFormats.includes(item.type)) ?? files[0];
      if (!file) return;
      event.preventDefault();
      if (!controlsLocked) void runDetectionOnFile(file);
    };

    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [controlsLocked, runDetectionOnFile]);

  const handleModeChange = (mode: DetectionMode) => {
    if (detectionMode !== mode) handleReset();
    setDetectionMode(mode);
    if (mode === "streetview" && detectionEngine === "smp") setDetectionEngine("sam3");
  };

  const API_BASE = import.meta.env.VITE_API_URL ?? `${import.meta.env.BASE_URL}api`;

  const handleScanMap = useCallback(async () => {
    if (controlsLocked || mapPanelRef.current?.isComparison()) return;

    if (mapPanelRef.current?.isStreetView()) {
      if (detectionEngine === "smp") {
        setStatusMessage("Choose SAM 3 or YOLO for Street View. SMP U-Net supports Buildings only.");
        return;
      }
      const pin = mapPanelRef.current.getPin();
      if (!pin) {
        setStatusMessage("Drop a pin on the map first");
        setTimeout(() => setStatusMessage(""), 3000);
        return;
      }
      setPreparation("Fetching Street View imagery…");
      try {
        const heading = mapPanelRef.current.getHeading();
        const res = await fetch(
          `${API_BASE}/streetview-image?lat=${pin.lat}&lng=${pin.lng}&heading=${heading}`
        );
        if (!res.ok) {
          const error = await res.json().catch(() => null);
          throw new Error(
            typeof error?.detail === "string" ? error.detail : "Could not load Street View imagery",
          );
        }
        const blob = await res.blob();
        const file = new File([blob], "streetview.jpg", { type: blob.type || "image/jpeg" });
        void runDetectionOnFile(file, "streetview");
      } catch (err) {
        console.error("Street view fetch failed:", err);
        const message = err instanceof Error ? err.message : "Could not load Street View imagery";
        setStatusMessage(`${message}. You can upload or paste an image instead.`);
      } finally {
        setPreparation("");
      }
      return;
    }

    const el = mapPanelRef.current?.getContainerEl();
    if (!el) return;

    // Auto-select mode based on active map view
    const scanMode: DetectionMode = mapPanelRef.current?.isSatelliteView()
      ? "satellite"
      : detectionMode;

    // Keep the current map size until the screenshot and its bounds are captured.
    setPreparation("Capturing map view…");
    try {
      const scanBounds: MapScanBounds | null =
        scanMode === "satellite" ? mapPanelRef.current?.getVisibleMapBounds() ?? null : null;
      const tiles = mapPanelRef.current?.getTileContainer();
      if (!tiles) throw new Error("Map imagery is still loading. Try again when the map is filled.");
      const canvas = captureMapTiles(el, tiles);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Canvas capture failed"))), "image/png")
      );
      const file = new File([blob], "map-capture.png", { type: "image/png" });
      void runDetectionOnFile(file, scanMode, scanBounds);
    } catch (err) {
      console.error("Map capture failed:", err);
      setStatusMessage(err instanceof Error ? err.message : "Map capture failed");
    } finally {
      setPreparation("");
    }
  }, [controlsLocked, runDetectionOnFile, API_BASE, detectionMode, detectionEngine]);

  const showAnalysisPanel = comparisonActive
    ? false
    : Boolean(imageUrl || detectionResult || isProcessing);

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-background">
      <div className="relative z-20 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:flex-row">
        {/* Map — fills available height when analysis panel is hidden */}
        <div
          className={`flex min-h-0 min-w-0 flex-1 flex-col border-border bg-card ${
            showAnalysisPanel ? "border-b md:border-b-0 md:border-r" : ""
          }`}
        >
          <MapToolbar
            detectionMode={detectionMode}
            setDetectionMode={handleModeChange}
            detectionEngine={detectionEngine}
            setDetectionEngine={setDetectionEngine}
            isProcessing={controlsLocked}
            handleScanMap={handleScanMap}
            runDetectionOnFile={runDetectionOnFile}
            fileInputRef={fileInputRef}
          />
          {statusMessage && !showAnalysisPanel && (
            <p role="status" className="shrink-0 border-b border-border/60 px-3 py-1.5 text-xs text-muted-foreground">
              {statusMessage}
            </p>
          )}
          <div className="relative min-h-0 flex-1">
            {preparation && (
              <p role="status" className="pointer-events-none absolute left-3 top-3 z-[600] rounded border border-border bg-card px-3 py-2 text-sm">
                {preparation}
              </p>
            )}
            {screenshotDrag && !controlsLocked && (
              <div
                className="pointer-events-none absolute inset-0 z-[400] flex items-center justify-center rounded-[var(--radius)] border-2 border-dashed border-primary bg-primary/10"
                role="status"
              >
                <p className="rounded-md bg-card/90 px-3 py-1.5 text-xs font-semibold text-primary">
                  Drop screenshot to analyze
                </p>
              </div>
            )}
            <ScreenshotDock
              isProcessing={controlsLocked}
              previewUrl={imageUrl}
              fileInputRef={fileInputRef}
            />
            <div className="h-full w-full overflow-hidden rounded-[var(--radius)] border border-border">
              <MapPanel
                ref={mapPanelRef}
                onPinDrop={setSelectedPin}
                onComparisonChange={setComparisonActive}
                selectedPin={selectedPin}
                buildingMarkers={buildingMapMarkers}
              />
            </div>
          </div>
        </div>

        {showAnalysisPanel && (
        <div className="relative z-20 flex min-h-0 w-full min-w-0 shrink-0 flex-col bg-card md:w-[clamp(300px,36%,520px)] md:overflow-hidden">
          <div className="shrink-0 border-b border-border px-4 py-2.5">
            <h2 className="text-sm font-semibold text-foreground">
              Detection results
            </h2>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-auto">
            {statusMessage && !isProcessing && (detectionResult || !imageUrl) && (
              <p role="status" className="px-4 py-2 text-sm text-foreground">
                {statusMessage}
              </p>
            )}
            {detectionResult && imageUrl ? (
              <DetectionOverlay
                imageUrl={imageUrl}
                result={detectionResult}
                onReset={handleReset}
                onUploadClick={() => document.getElementById("facade-file-input")?.click()}
                isProcessing={isProcessing}
                satelliteMode={detectionMode === "satellite"}
                hasMapLinkedPoints={buildingMapMarkers.length > 0}
                onDownloadBuildingExport={handleDownloadBuildingExport}
                onDownloadFootprintsExport={handleDownloadFootprintsExport}
              />
            ) : imageUrl && statusMessage && !isProcessing ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-5 p-10">
                <img
                  src={imageUrl}
                  alt="Uploaded image for analysis"
                  className="max-h-64 rounded-[var(--radius)] border border-border/70 bg-background/20 object-contain shadow-[0_14px_30px_-22px_rgba(0,0,0,0.75)]"
                />
                <p className="font-mono text-sm text-destructive">{statusMessage}</p>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const input = lastInput.current;
                      if (input) void runDetectionOnFile(input.file, input.mode, input.bounds);
                    }}
                    className="rounded-[var(--radius)] border border-primary/40 bg-primary/10 px-3 py-1.5 font-mono text-xs text-primary transition-all hover:bg-primary/15 hover:border-primary/55"
                  >
                    Try again
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-[var(--radius)] border border-border/70 bg-background/10 px-3 py-1.5 font-mono text-xs text-muted-foreground transition-colors hover:bg-muted/40"
                  >
                    Upload different
                  </button>
                </div>
              </div>
            ) : isProcessing ? (
              <div className="p-6" role="status"><h2 className="text-base font-semibold">Processing imagery</h2><p className="mt-2 text-sm text-muted-foreground">Running {engineNames[detectionEngine]} on the selected image.</p><progress className="mt-4 h-1 w-full" aria-label="Inference progress" /></div>
            ) : null}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}

function MapToolbar({
  detectionMode,
  setDetectionMode,
  detectionEngine,
  setDetectionEngine,
  isProcessing,
  handleScanMap,
  runDetectionOnFile,
  fileInputRef,
}: {
  detectionMode: DetectionMode;
  setDetectionMode: (mode: DetectionMode) => void;
  detectionEngine: DetectionEngineId;
  setDetectionEngine: (id: DetectionEngineId) => void;
  isProcessing: boolean;
  handleScanMap: () => void;
  runDetectionOnFile: (file: File) => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="scan-command-bar relative flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border bg-card px-2 py-2 sm:px-3">
      <div role="group" aria-label="Detection targets" className="scan-control-group flex shrink-0 rounded-[var(--radius)] border border-input bg-background">
        <button
          type="button"
          onClick={() => setDetectionMode("streetview")}
          aria-pressed={detectionMode === "streetview"}
          disabled={isProcessing}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2 py-1 text-xs font-medium transition-colors ${
            detectionMode === "streetview"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-primary/10 hover:text-primary"
          } ${isProcessing ? "pointer-events-none opacity-50" : ""}`}
        >
          <DoorOpen className="h-3 w-3 shrink-0" />
          Entrances
        </button>
        <button
          type="button"
          onClick={() => setDetectionMode("satellite")}
          aria-pressed={detectionMode === "satellite"}
          disabled={isProcessing}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-l border-border/70 px-2 py-1 text-xs font-medium transition-colors ${
            detectionMode === "satellite"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-primary/10 hover:text-primary"
          } ${isProcessing ? "pointer-events-none opacity-50" : ""}`}
        >
          <Building2 className="h-3 w-3 shrink-0" />
          Buildings
        </button>
      </div>
      <div role="group" aria-label="Detection model" className="scan-control-group flex max-w-full shrink-0 flex-wrap rounded-[var(--radius)] border border-input bg-background">
        {(
          [
            ["smp", "SMP U-Net", Building2],
            ["sam3", "SAM 3", Boxes],
            ["yolo", "YOLO v9", Boxes],
            ["yolo_world", "YOLO v8-world", Boxes],
          ] as const
        ).map(([id, label, Icon], index) => (
          <button
            key={id}
            type="button"
            onClick={() => setDetectionEngine(id)}
            aria-pressed={detectionEngine === id}
            disabled={isProcessing || (id === "smp" && detectionMode === "streetview")}
            title={id === "smp" ? "Satellite building detection only" : undefined}
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap disabled:opacity-50 px-2 py-1 text-[11px] font-medium transition-colors ${
              index > 0 ? "border-l border-border/70" : ""
            } ${
              detectionEngine === id
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            } ${isProcessing ? "pointer-events-none opacity-50" : ""}`}
          >
            <Icon className="h-3 w-3 shrink-0" />
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        disabled={isProcessing}
        className={`group ml-auto flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[var(--radius)] border border-primary/40 bg-primary/10 px-2 py-1 font-medium text-xs text-primary transition-colors hover:bg-primary/15 ${
          isProcessing ? "pointer-events-none opacity-50" : ""
        }`}
      >
        <Upload className="h-3.5 w-3.5 shrink-0" />
        Upload
      </button>
      <input
          id="facade-file-input"
          ref={fileInputRef}
          type="file"
          accept={imageFormats.join(",")}
          disabled={isProcessing}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) runDetectionOnFile(file);
            e.target.value = "";
          }}
          className="hidden"
      />
      <button
        type="button"
        onClick={handleScanMap}
        disabled={isProcessing}
        className={`group flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius)] border border-primary/40 bg-primary/10 px-2 py-1 font-medium text-xs text-primary transition-colors hover:bg-primary/15 ${
          isProcessing ? "pointer-events-none opacity-50" : ""
        }`}
      >
        <ScanSearch className="h-3.5 w-3.5 shrink-0" />
        Scan Map
      </button>
    </div>
  );
}

export default Index;
