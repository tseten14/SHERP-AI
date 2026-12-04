import { Suspense, type ReactNode } from "react";
import { WorkspaceShell } from "@/components/workspace/shell";
import "maplibre-gl/dist/maplibre-gl.css";
import "../map/map.css";
import "../maps/realworld-simulation/realworld.css";
import "./workspace.css";
import "./mapping.css";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<p role="status">Opening workspace…</p>}>
      <WorkspaceShell>{children}</WorkspaceShell>
    </Suspense>
  );
}
