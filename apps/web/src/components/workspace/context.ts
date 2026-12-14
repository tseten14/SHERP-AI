"use client";

import { createContext, useContext } from "react";

export type GeographicView = {
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
};

export const WorkspaceRoute = createContext<string | null>(null);
// Separate readers from publishers so camera updates do not rerender tools that only report a view.
export const WorkspaceGeography = createContext<GeographicView | null>(null);
export const WorkspaceGeographyChange = createContext<
  ((view: GeographicView) => void) | null
>(null);

export function useWorkspacePath() {
  const path = useContext(WorkspaceRoute);
  if (!path) throw Error("A mapping tool must be inside the workspace.");
  return path;
}

export function useWorkspaceGeography() {
  return useContext(WorkspaceGeography);
}

export function usePublishWorkspaceGeography() {
  const publish = useContext(WorkspaceGeographyChange);
  if (!publish) throw Error("A mapping tool must be inside the workspace.");
  return publish;
}
