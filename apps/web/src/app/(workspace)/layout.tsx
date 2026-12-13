import { Suspense, type ReactNode } from "react";
import { WorkspaceShell } from "@/components/workspace/shell";
import { companions, type WorkspaceCompanion } from "@/lib/companion-apps";
import "./workspace.css";

const workspaceCompanions = companions.map(
  (app): WorkspaceCompanion => ({
    id: app.id,
    label: app.label,
    href: app.href,
    geolocation: "geolocation" in app,
  }),
);

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<p role="status">Opening workspace…</p>}>
      <WorkspaceShell companions={workspaceCompanions}>{children}</WorkspaceShell>
    </Suspense>
  );
}
