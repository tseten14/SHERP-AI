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

it("filters model scores inclusively without changing source detections", () => {
  const detections = [0.2, 0.65, 0.9].map((confidence, i) => ({
    confidence, id: String(i), label: "Entrance",
    bbox: { xmin: 12, ymin: 8, xmax: 25, ymax: 40 },
  }));
  const result = { image_width: 100, image_height: 80, processing_time_s: 0.5, detections };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<DetectionOverlay result={result} imageUrl="/fixture.png" onReset={() => {}} />));
    const slider = container.querySelector<HTMLInputElement>('input[type="range"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(slider, "65");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).toContain("2 of 3 shown");
    expect(container.textContent).not.toContain("20.0%");
    expect(detections).toHaveLength(3);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
