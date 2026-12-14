// Tseten Sherpa — World Simulation
"use client";

import { useEffect, useRef } from "react";
import { useWorkspaceGeography, useWorkspacePath } from "@/components/workspace/context";

const tokens = [
  "--ui-fill", "--ui-fill-hover", "--radius-panel", "--radius-control",
  "--ui-surface", "--ui-raised", "--ui-text", "--ui-muted", "--ui-line",
  "--ui-accent", "--ui-action", "--color-on-signal", "--font-body", "--font-data",
];

export default function GamingSimulation() {
  const frame = useRef<HTMLIFrameElement>(null);
  const active = useWorkspacePath() === "/maps/gaming-simulation";
  const view = useWorkspaceGeography();

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const sync = () => {
      // Keep the embedded engine warm without rendering behind another tool.
      element.contentWindow?.postMessage({
        type: "sherp-world",
        active,
        center: active ? view?.center : undefined,
      }, location.origin);
      const root = element.contentDocument?.documentElement;
      if (!root || !active) return;
      const styles = getComputedStyle(document.documentElement);
      for (const token of tokens) root.style.setProperty(token, styles.getPropertyValue(token));
    };
    sync();
    element.addEventListener("load", sync);
    window.addEventListener("sherpai-theme", sync);
    return () => {
      element.removeEventListener("load", sync);
      window.removeEventListener("sherpai-theme", sync);
    };
  }, [active, view]);

  return (
    <iframe
      ref={frame}
      className="gaming-frame"
      title="World Simulation"
      src="/gaming-simulation/index.html"
      allow="fullscreen; geolocation"
    />
  );
}
