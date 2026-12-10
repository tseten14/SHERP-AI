"use client";

import Link from "next/link";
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
        {workspaceGroups(companions).map((group) => (
          <div className="workspace-menu-group" key={group.title}>
            <p data-beta={group.beta}>
              {group.title}
              {group.beta && (
                <>
                  {" "}
                  <span className="workspace-switcher-beta">(BETA)</span>
                </>
              )}
            </p>
            {group.title === "Geography" ? (
              // Return to the studio with its document-level content policy.
              // eslint-disable-next-line @next/next/no-html-link-for-pages
              <a className="switcher-home" href="/">
                Home
              </a>
            ) : null}
            {group.links.map((item) => (
              <Link
                prefetch={false}
                onNavigate={() => {
                  if (menu.current) {
                    menu.current.open = false;
                    menu.current.querySelector("summary")?.focus();
                  }
                }}
                key={item.href}
                href={item.href}
                aria-current={item.href === active ? "page" : undefined}
              >
                {item.label}
              </Link>
            ))}
          </div>
        ))}
      </nav>
    </details>
  );
}
