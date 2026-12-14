"use client";

import { switcherId, WorkspaceIndex } from "./workspace-index";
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
    // A link used before hydration carries the native summary target.
    // Consume only that fragment, leaving other navigation and focus alone.
    if (location.hash === `#${switcherId}`) {
      if (document.activeElement === document.body)
        menu.current?.querySelector("summary")?.focus({ preventScroll: true });
      window.history.replaceState(null, "", location.pathname + location.search);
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
      <summary id={switcherId}>Workspaces</summary>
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
