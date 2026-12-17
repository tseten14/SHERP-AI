/** In plain language: Checks MapNavigation behavior, including regressions that should not return after a change. */
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const map = vi.hoisted(() => ({ flyTo: vi.fn(), flyToBounds: vi.fn(), getZoom: () => 16 }));
vi.mock("react-leaflet", () => ({ useMap: () => map }));
import { FlyTo, FitBounds } from "./MapNavigation";

beforeEach(() => vi.clearAllMocks());

describe("explicit map navigation", () => {
  it("does not zoom on initial load or building selection, but still supports explicit jumps", () => {
    const { rerender } = render(<FlyTo target={null} version={0} />);
    rerender(<FlyTo target={[21, -83.7]} version={0} />);
    rerender(<FlyTo target={[42.25, -83.8]} version={0} />);
    expect(map.flyTo).not.toHaveBeenCalled();
    rerender(<FlyTo target={[42.25, -83.8]} version={1} />);
    expect(map.flyTo).toHaveBeenCalledOnce();
    rerender(<FlyTo target={[42.35, -83.9]} version={1} />);
    expect(map.flyTo).toHaveBeenCalledOnce();
  });

  it("keeps the view fixed when selecting another grid cell", () => {
    const { rerender } = render(<FitBounds target={null} version={0} />);
    rerender(<FitBounds target={[[21, -83.7], [22, -82.7]]} version={1} />);
    expect(map.flyToBounds).toHaveBeenCalledOnce();
    rerender(<FitBounds target={[[22, -82.7], [23, -155]]} version={1} />);
    expect(map.flyToBounds).toHaveBeenCalledOnce();
    rerender(<FitBounds target={[[22, -82.7], [23, -155]]} version={2} />);
    expect(map.flyToBounds).toHaveBeenCalledTimes(2);
  });

  it("does not replay a blocked navigation when switching layers", () => {
    const { rerender } = render(<FlyTo target={null} version={0} />);
    rerender(<FlyTo target={null} version={1} />);
    rerender(<FlyTo target={[21, -83.7]} version={1} />);
    expect(map.flyTo).not.toHaveBeenCalled();
  });
});

it("accepts parent map handoffs only from authorized origins with valid coordinates", async () => {
  const { listenForWorkspaceCenter } = await import("../../../../../../../packages/map/src/workspace-center");
  const apply = vi.fn();
  const parent = document.createElement("iframe");
  document.body.appendChild(parent);
  const source = parent.contentWindow!;
  vi.stubGlobal("parent", source);
  const stop = listenForWorkspaceCenter(apply, "https://study.example");
  try {
    const send = (origin: string, center: number[], from: Window = source) =>
      window.dispatchEvent(new MessageEvent("message", { source: from, origin, data: { type: "sherpai:map-center", center } }));
    send("https://unrelated.example", [-83,42]);
    send("https://study.example", [-83,99]);
    send("https://study.example", [-83,42], window);
    expect(apply).not.toHaveBeenCalled();
    send("https://study.example", [-83,42]);
    expect(apply).toHaveBeenCalledExactlyOnceWith(42,-83);
    stop();
    send("https://study.example", [-83,42]);
    expect(apply).toHaveBeenCalledOnce();
  } finally { stop(); vi.unstubAllGlobals(); parent.remove(); }
});
