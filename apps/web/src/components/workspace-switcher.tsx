"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { companions } from "@/lib/companion-apps";

const groups = [
  {
    title: "Geography",
    links: [
      { href: "/map", label: "Explore Map" },
      { href: "/map?mode=navigate", label: "Navigate" },
      { href: "/maps/realworld-simulation", label: "RealWorld Simulation" },
    ],
  },
  { title: "Analysis", links: companions },
];

export function WorkspaceSwitcher({ active }: { active: string }) {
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
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && menu.current?.open) {
          menu.current.open = false;
          menu.current.querySelector("summary")?.focus();
        }
      }}
    >
      <summary>Workspaces</summary>
      <nav aria-label="Project workspace">
        {groups.map((group) => (
          <div key={group.title}>
            <p>{group.title}</p>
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
        {/* Return to the studio with its document-level content policy. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="switcher-home" href="/">
          SherpAI home
        </a>
      </nav>
    </details>
  );
}
