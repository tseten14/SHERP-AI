"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { companions } from "@/lib/companion-apps";
import { mappingTools } from "@/lib/mapping-tools";
import { estatePath } from "@/features/real-estate/model";

const geography = {
  title: "Geography",
  links: [
    { href: "/map", label: "Explore Map" },
    { href: "/maps/realworld-simulation", label: "Driving Simulation" },
    { href: "/maps/gaming-simulation", label: "World Simulation" },
    { href: estatePath, label: "Real Estate" },
  ],
} as const;

const groups: {
  title: string;
  links: readonly { href: string; label: string }[];
  beta?: boolean;
}[] = [
  geography,
  { title: "Mapping", links: mappingTools, beta: true },
  ...(companions.length
    ? [{ title: "Analysis" as const, links: [...companions] }]
    : []),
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
