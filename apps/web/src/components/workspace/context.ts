"use client";

import { createContext, useContext } from "react";

export type GeographicView = {
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
};

export const WorkspaceContext = createContext<{
  activePath: string;
  geography: GeographicView | null;
  setGeography: (view: GeographicView) => void;
} | null>(null);

export function useWorkspace() {
  const state = useContext(WorkspaceContext);
  if (!state) throw Error("A mapping tool must be inside the workspace.");
  return state;
}
