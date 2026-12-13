"use client";

import { WorkspaceIndex } from "./workspace-index";
import { useEffect, useRef } from "react";
import type { WorkspaceCompanion } from "@/lib/companion-apps";
import { workspaceGroups } from "@/lib/workspace-directory";

export function WorkspaceSwitcher({
  active,
  companions,
}: {
  active: string;
  companions: readonly WorkspaceCompanion[];
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // The native menu works before hydration. A link followed that early
    // loads a new document, so Next's onNavigate cannot restore focus.
    const navigation = performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined;
    if (
      document.referrer &&
      navigation?.type === "navigate" &&
      document.activeElement === document.body &&
      !location.hash
    ) {
      const from = new URL(document.referrer);
      const switched =
        from.origin === location.origin &&
        from.pathname !== "/" &&
        from.pathname !== location.pathname &&
        Array.from(menu.current?.querySelectorAll("nav a") ?? []).some(
          (link) => link.getAttribute("href") === from.pathname,
        );
      if (switched)
        menu.current?.querySelector("summary")?.focus({ preventScroll: true });
    }
    const closeOutside = (event: PointerEvent) => {
      if (menu.current && !menu.current.contains(event.target as Node))
        menu.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  return (
    <details
      className="workspace-switcher"
      ref={menu}
      onKeyDown={(event) => {
        if (event.key === "Escape" && menu.current?.open) {
          menu.current.open = false;
          menu.current.querySelector("summary")?.focus();
        }
      }}
    >
      <summary>Workspaces</summary>
      <nav className="workspace-menu" aria-label="Project workspace">
        <WorkspaceIndex
          active={active}
          groups={workspaceGroups(companions)}
          onSelect={() => {
            if (!menu.current) return;
            menu.current.open = false;
            menu.current.querySelector("summary")?.focus();
          }}
        />
      </nav>
    </details>
  );
}
