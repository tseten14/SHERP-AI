import { expect, it } from "vitest";
import { parseDetectionResult } from "./backendDetection";

it("rejects malformed geometry, impossible scores and synthetic service output", () => {
  const envelope = { image_width: 12, image_height: 14, processing_time_s: 1, detections: [] };
  expect(parseDetectionResult(envelope, "smp").engine).toBe("smp");
  expect(() => parseDetectionResult({ ...envelope, mock: true }, "smp")).toThrow();
  const feature = { id: "one", label: "building", confidence: 0.8, bbox: {xmin: 0, xmax: 10, ymin: 2, ymax: 12} };
  for (const invalid of [{ ...feature, confidence: 1.01 }, { ...feature, polygon: [[NaN, 4]] }]) {
    expect(() => parseDetectionResult({ ...envelope, detections: [invalid] }, "smp")).toThrow();
  }
});
