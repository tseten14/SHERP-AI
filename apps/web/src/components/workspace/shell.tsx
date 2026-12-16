"use client";

import { Component, type ReactNode, useState } from "react";
import { usePathname } from "next/navigation";
import Navigation from "@/app/(workspace)/map/client";
import Simulation from "@/app/(workspace)/maps/realworld-simulation/client";
import GamingSimulation from "@/app/(workspace)/maps/gaming-simulation/client";
import type { WorkspaceCompanion } from "@/lib/companion-apps";
import { mappingTools } from "@/lib/mapping-tools";
import { estatePath } from "@/features/real-estate/model";
import dynamic from "next/dynamic";
import Link from "next/link";
import { SiteAssistant } from "../site/site-assistant";
import { FullscreenToggle } from "../site/fullscreen-toggle";
import { ThemeToggle } from "../theme-toggle";
import { StudioIcon } from "../studio-icon";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { CompanionPane } from "./companion-pane";
import {
  WorkspaceGeography,
  WorkspaceGeographyChange,
  WorkspaceRoute,
  type GeographicView,
} from "./context";

const RealEstate = dynamic(() => import("@/features/real-estate/workspace"), {
  ssr: false,
});

class PaneBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <div className="workspace-unavailable" role="alert">
          <h2>This tool could not load.</h2>
          <button
            className="button"
            onClick={() => this.setState({ failed: false })}
          >
            Retry tool
          </button>
        </div>
      );
    return this.props.children;
  }
}

function GeographyProvider({ children }: { children: ReactNode }) {
  const [geography, setGeography] = useState<GeographicView | null>(null);
  return (
    <WorkspaceGeographyChange.Provider value={setGeography}>
      <WorkspaceGeography.Provider value={geography}>
        {children}
      </WorkspaceGeography.Provider>
    </WorkspaceGeographyChange.Provider>
  );
}

export function WorkspaceShell({
  children,
  companions,
}: {
  children: ReactNode;
  companions: readonly WorkspaceCompanion[];
}) {
  const activePath = usePathname();
  const mappingTool = mappingTools.find((item) => item.href === activePath);
  const current =
    mappingTool ?? companions.find((item) => item.href === activePath);
  const simulator = "/maps/realworld-simulation";
  // World Simulation uses this legacy path. The local game opens at /gaming-simulation.
  const gaming = "/maps/gaming-simulation";
  // Stable path keys preserve maps and iframes across workspace switches.
  // Hidden panes stay mounted, so each must pause its own background work.
  // Mapping tools use route children and skip this cache.
  const [visited, setVisited] = useState<string[]>(
    mappingTool ? [] : [activePath],
  );
  if (
    activePath !== "/map" &&
    activePath !== simulator &&
    activePath !== gaming &&
    activePath !== estatePath &&
    !current
  )
    return children;
  if (!mappingTool && !visited.includes(activePath))
    setVisited([...visited, activePath]);

  return (
    <WorkspaceRoute.Provider value={activePath}>
      {activePath === "/map" && (
        <link rel="preconnect" href="https://tiles.openfreemap.org" crossOrigin="anonymous" />
      )}
      <GeographyProvider>
        <div className="instrument-shell">
          <header className="instrument-header sherp-bar">
            {/* Crossing to the studio reloads its narrower document policy. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" className="sherp-brand" aria-label="SherpAI home">
              <span className="sherp-mark" aria-hidden="true" />
              <span className="instrument-wordmark">SherpAI</span>
            </a>
            <WorkspaceSwitcher active={activePath} companions={companions} />
            {current ? (
              <h1 className="instrument-title">{current.label}</h1>
            ) : (
              <span className="instrument-title">
                {activePath === simulator
                  ? "Driving Simulation"
                  : activePath === gaming
                    ? "World Simulation"
                    : activePath === estatePath
                      ? "Real Estate"
                      : "Explore Map"}
              </span>
            )}
            <div className="instrument-header-actions">
              <SiteAssistant workspace />
              <Link
                href="/settings"
                className="instrument-settings"
                aria-label="Settings"
                title="Settings"
              >
                <StudioIcon name="settings" />
                <span>Settings</span>
              </Link>
              <FullscreenToggle />
              <ThemeToggle />
            </div>
          </header>
          {visited.map((path) => {
            const app = companions.find((item) => item.href === path);
            return (
              <div
                key={path}
                className="instrument-pane"
                hidden={path !== activePath}
              >
                <PaneBoundary>
                  {path === "/map" ? (
                    <Navigation />
                  ) : path === simulator ? (
                    <Simulation />
                  ) : path === gaming ? (
                    <GamingSimulation />
                  ) : path === estatePath ? (
                    <RealEstate active={path === activePath} />
                  ) : app ? (
                    <CompanionPane app={app} />
                  ) : null}
                </PaneBoundary>
              </div>
            );
          })}
          {mappingTool && <div className="instrument-pane">{children}</div>}
        </div>
      </GeographyProvider>
    </WorkspaceRoute.Provider>
  );
}
