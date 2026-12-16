"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { WorkspaceCompanion } from "@/lib/companion-apps";
import {
  useWorkspaceGeography,
  useWorkspacePath,
  type GeographicView,
} from "./context";

type Status = {
  ready: boolean;
  href: string | null;
  mounted: boolean;
  localWorkspace: boolean;
};

function localWorkspaceHost() {
  return /^(localhost|127\.0\.0\.1)(?::\d+)?$/i.test(location.host);
}

function GeographyTransfer({
  onSend,
}: {
  onSend: (center: GeographicView["center"]) => void;
}) {
  const geography = useWorkspaceGeography();
  if (!geography) return null;
  return (
    <div className="geo-transfer">
      <span>Explore center</span>
      <output>
        {geography.center[1].toFixed(4)}°, {geography.center[0].toFixed(4)}°
      </output>
      <button type="button" onClick={() => onSend(geography.center)}>
        Send map center
      </button>
    </div>
  );
}

export function CompanionPane({ app }: { app: WorkspaceCompanion }) {
  const activePath = useWorkspacePath();
  const active = activePath === app.href;
  const [status, setStatus] = useState<Status | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = status?.ready;
  const iframeHref = status?.ready ? status.href : null;
  const loaded = iframeHref !== null && loadedSrc === iframeHref;
  useEffect(() => {
    // Hidden panes stay mounted, but only the visible tool should poll during startup.
    if (!active || ready) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let retries = 0;
    async function probe() {
      try {
        const response = await fetch("/api/workspace/" + app.id, {
          cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        if (!response.ok) throw Error();
        const next: Status = await response.json();
        if (controller.signal.aborted) return;
        setStatus(next);
        if (next.ready || !next.localWorkspace || !next.href) return;
      } catch {
        if (controller.signal.aborted) return;
        setStatus({
          ready: false,
          href: null,
          localWorkspace: localWorkspaceHost(),
          mounted: false,
        });
      }
      if (++retries < 15) timer = setTimeout(probe, 4000);
    }
    void probe();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active, app.id, attempt, ready]);

  useEffect(() => {
    const player = frame.current;
    if (app.id !== "geo-video" || !player || !status?.href || !ready) return;
    const origin = new URL(status.href, location.href).origin;
    const syncTheme = () => {
      player.contentWindow?.postMessage(
        { type: "sherpai:theme", dark: document.documentElement.classList.contains("dark") },
        origin,
      );
    };
    syncTheme();
    player.addEventListener("load", syncTheme);
    window.addEventListener("sherpai-theme", syncTheme);
    return () => {
      player.removeEventListener("load", syncTheme);
      window.removeEventListener("sherpai-theme", syncTheme);
    };
  }, [app.id, ready, status?.href]);

  // Offer coordinate transfer only to tools that handle this message.
  // Send on user action and restrict delivery to the resolved iframe origin.
  const supportsCenter = [
    "a2-footprints",
    "cv-scan-satellite",
    "traffic-geoai",
    "autonomy-roadmate",
  ].includes(app.id);
  return (
    <section className="companion-pane" aria-label={app.label}>
      {supportsCenter && loaded && (
        <GeographyTransfer
          onSend={(center) => {
            if (!frame.current || !status?.href) return;
            frame.current.contentWindow?.postMessage(
              { type: "sherpai:map-center", center },
              new URL(status.href, location.href).origin,
            );
          }}
        />
      )}
      {status?.ready && status.href ? (
        <iframe
          ref={frame}
          title={app.label}
          className="workspace-frame"
          src={status.href}
          onLoad={() => setLoadedSrc(iframeHref)}
          referrerPolicy="strict-origin"
          allow={
            app.geolocation
              ? "geolocation; clipboard-write"
              : app.id === "geo-video" ? "fullscreen" : "clipboard-write"
          }
        />
      ) : (
        <div className="workspace-unavailable">
          {status ? (
            <>
              <h2 role="alert">Workspace unavailable</h2>
              <p>
                {status.localWorkspace && status.href
                  ? app.id === "geo-video"
                    ? "Geo-Video may still be setting up. Check the SherpAI terminal for startup details."
                    : status.mounted
                      ? "The local service may still be starting."
                      : "Start the local service and retry."
                  : "Check the service address and connection, then retry."}
              </p>
              {status.localWorkspace && !status.mounted && (
                <code>npm run dev</code>
              )}
              <button
                className="button"
                onClick={() => {
                  setLoadedSrc(null);
                  setStatus(null);
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </button>
              <Link
                prefetch={false}
                className="text-link"
                href={app.id === "geo-video"
                  ? "/settings/user-guide#geo-video-recordings-and-exports"
                  : "/settings/user-guide"}
              >
                Open user guide
              </Link>
            </>
          ) : (
            <p className="workspace-loading-state" role="status">
              Opening {app.label}…
            </p>
          )}
        </div>
      )}
    </section>
  );
}
