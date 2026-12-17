import type { DetectionEngineId, DetectionResult } from "@/types/detection";

const API_BASE = import.meta.env.VITE_API_URL ?? `${import.meta.env.BASE_URL}api`;

// Detection can take a while because SAM 3 is heavy and depends on model download,
// input image size, and available hardware acceleration.
// We set a generous timeout so the UI can surface a readable error instead of
// failing immediately for long-running scans.
const DETECTION_TIMEOUT_MS = 8 * 60 * 1000; // 8 minutes

export function parseDetectionResult(value: unknown, requestedEngine: DetectionEngineId): DetectionResult {
  const body = value as Partial<DetectionResult> | null;
  if (!body || body.mock || !Number.isInteger(body.image_width) || body.image_width! <= 0 ||
      !Number.isInteger(body.image_height) || body.image_height! <= 0 ||
      !Number.isFinite(body.processing_time_s) || body.processing_time_s! < 0 ||
      !Array.isArray(body.detections)) throw new Error("Inference returned an invalid image result.");
  const ids = new Set<string>();
  for (const feature of body.detections) {
    const box = feature?.bbox;
    if (!box || typeof feature.id !== "string" || ids.has(feature.id) ||
        typeof feature.label !== "string" || !feature.label.trim() ||
        !Number.isFinite(feature.confidence) || feature.confidence < 0 || feature.confidence > 1 ||
        ![box.xmin, box.ymin, box.xmax, box.ymax].every(Number.isFinite) ||
        box.xmax < box.xmin || box.ymax < box.ymin ||
        (feature.polygon != null && (!Array.isArray(feature.polygon) || !feature.polygon.every(
          point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite))))) {
      throw new Error("Inference returned invalid feature geometry or model scores.");
    }
    ids.add(feature.id);
  }
  if (body.engine && body.engine !== requestedEngine) throw new Error("Inference returned a different model than requested.");
  return { ...body, engine: requestedEngine } as DetectionResult;
}

export async function runBackendDetection(
  imageFile: File,
  mode: "streetview" | "satellite" = "streetview",
  engine: DetectionEngineId = "smp",
): Promise<DetectionResult> {
  // The backend expects a multipart/form-data upload with the image bytes.
  const formData = new FormData();
  formData.append("file", imageFile);

  // Use an AbortController so we can stop the request if it runs longer than the timeout.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DETECTION_TIMEOUT_MS);

  // POST /detect — engines: smp | sam3 | sam3.1 | yolo | yolo_world
  try {
    const response = await fetch(`${API_BASE}/detect?mode=${mode}&engine=${engine}`, {
      method: "POST",
      body: formData,
      signal: controller.signal,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(
        typeof error?.detail === "string"
          ? error.detail
          : `Detection failed: ${response.status}`,
      );
    }
    return parseDetectionResult(await response.json(), engine);
  } finally {
    clearTimeout(timeoutId);
  }
}
