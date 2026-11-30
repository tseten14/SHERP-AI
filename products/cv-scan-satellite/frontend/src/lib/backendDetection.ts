import type { DetectionEngineId, DetectionResult } from "@/types/detection";

const API_BASE = import.meta.env.VITE_API_URL ?? `${import.meta.env.BASE_URL}api`;

// Detection can take a while because SAM 3 is heavy and depends on model download,
// input image size, and available hardware acceleration.
// We set a generous timeout so the UI can surface a readable error instead of
// failing immediately for long-running scans.
const DETECTION_TIMEOUT_MS = 8 * 60 * 1000; // 8 minutes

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

  // POST /detect — engines: smp | sam3 | yolo | yolo_world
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
    return (await response.json()) as DetectionResult;
  } finally {
    clearTimeout(timeoutId);
  }
}
