import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import DetectionOverlay from "./DetectionOverlay";

it("compares the source image with the detection overlay while preserving the results", () => {
  const result = {
    image_width: 100,
    image_height: 80,
    processing_time_s: 0.5,
    detections: [{
      id: "fixture-1",
      label: "Entrance",
      confidence: 0.9,
      bbox: { xmin: 12, ymin: 8, xmax: 25, ymax: 40 },
    }],
  };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<DetectionOverlay result={result} imageUrl="/fixture.png" onReset={() => {}} />));
    const source = container.querySelector("img")!;
    act(() => { source.dispatchEvent(new Event("load")); });
    const toggle = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(toggle.labels?.[0]?.textContent).toContain("Detection overlay");
    expect(container.querySelector("svg title")?.textContent).toBe("Entrance 90.0%");
    act(() => toggle.click());
    expect(container.querySelector("svg title")).toBeNull();
    expect(source).toBeVisible();
    expect(container.textContent).toContain("90.0%");
    act(() => toggle.click());
    expect(container.querySelector("svg title")?.textContent).toBe("Entrance 90.0%");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
