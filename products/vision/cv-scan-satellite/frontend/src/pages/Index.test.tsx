import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runBackendDetection } from "@/lib/backendDetection";
import Index from "./Index";

vi.mock("@/components/MapPanel", () => ({ default: () => null }));
vi.mock("@/lib/backendDetection", () => ({ runBackendDetection: vi.fn() }));

const detect = vi.mocked(runBackendDetection);
const revokeObjectURL = vi.fn();
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() { return "blob:scan"; }
    static revokeObjectURL = revokeObjectURL;
  });
  detect.mockReset();
  revokeObjectURL.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<Index />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

test("one drop on the screenshot dock submits one inference request", async () => {
  detect.mockReturnValue(new Promise(() => {}));
  const file = new File(["test image"], "capture.png", { type: "image/png" });
  const drop = new Event("drop", { bubbles: true });
  Object.defineProperty(drop, "dataTransfer", {
    value: { types: ["Files"], files: [file] },
  });

  const dock = container.querySelector('[aria-label="Screenshot input"] label');
  expect(dock).not.toBeNull();
  await act(async () => { dock?.dispatchEvent(drop); });

  expect(detect).toHaveBeenCalledExactlyOnceWith(file, "streetview", "sam3");
});

test("shows local feedback for unsupported, empty and oversized uploads", () => {
  const input = container.querySelector<HTMLInputElement>("#facade-file-input")!;
  function choose(file: File) {
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    act(() => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  }

  choose(new File(["plain text"], "notes.txt", { type: "text/plain" }));
  expect(container.querySelector('[role="status"]')).toHaveTextContent("Choose a JPEG, PNG or WebP image.");
  choose(new File([], "empty.png", { type: "image/png" }));
  expect(container.querySelector('[role="status"]')).toHaveTextContent("The image file is empty.");
  choose(new File([new Uint8Array(25_000_001)], "large.jpg", { type: "image/jpeg" }));
  expect(container.querySelector('[role="status"]')).toHaveTextContent("The image exceeds 25 MB.");
  expect(detect).not.toHaveBeenCalled();
});

test("releases the upload preview when leaving the scanner", async () => {
  detect.mockResolvedValue({ image_width: 100, image_height: 100, detections: [], processing_time_s: 0.1 });
  const input = container.querySelector<HTMLInputElement>("#facade-file-input")!;
  const file = new File(["scan image"], "facade.png", { type: "image/png" });
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });

  expect(container.querySelector('[src="blob:scan"]')).not.toBeNull();
  expect(revokeObjectURL).not.toHaveBeenCalled();
  act(() => root.render(null));
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:scan");
});
