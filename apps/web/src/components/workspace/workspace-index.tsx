"use client";

import Link from "next/link";
import { WorkspaceIcon } from "../studio-icon";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { workspaceGroups } from "@/lib/workspace-directory";

type Groups = ReturnType<typeof workspaceGroups>;

export const switcherId = "workspace-switcher";
const subscribe = () => () => {};

// Index common task names as well as the labels shown in the directory.
const terms: Record<string, string> = {
  "/map": "layers streets measure objects survey",
  "/maps/realworld-simulation": "route traffic car truck offline ann arbor",
  "/gaming-simulation": "native offline game godot metal test track",
  "/maps/gaming-simulation": "earth 3d camera",
  "/maps/real-estate": "property parcels",
  "/tools/geodata-engine": "geodata engine import datasets etl csv pipeline geojson pyspark validate clean duplicates coordinates publish versioned map observation",
  "/tools/mapdiff-ai": "compare changes review proposals machine learning training fine-tuning model notebook",
  "/tools/geo-video": "geovideo geo video dashcam gps lanes tracking objects segmentation",
  "/tools/thermalpredict-ai": "heat temperature",
  "/tools/cv-scan-satellite": "imagery detections",
  "/tools/traffic-geoai": "road prediction",
  "/tools/ndc-data-explorer": "climate ndc emissions",
};

function matches(groups: Groups, query: string) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return groups.map(({ title, links }) => ({
    title,
    links: links.filter(({ label, href }) => {
      const text = [title, label, terms[href]].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    }),
  })).filter(({ links }) => links.length);
}

export function WorkspaceIndex({ groups, active, onSelect }: {
  groups: Groups;
  active?: string;
  onSelect?: () => void;
}) {
  // Only native menu links need a focus target across a document load.
  // Once hydrated, Next handles the clean URL and calls onSelect.
  const nativeMenu = useSyncExternalStore(subscribe, () => false, () => !!onSelect);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const results = matches(groups, query);
  const filtered = !!query.trim();
  const count = results.reduce((total, group) => total + group.links.length, 0);
  const Heading = onSelect ? "p" : "h3";

  useEffect(() => {
    const field = input.current!;
    const menu = field.closest("details");
    function shortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey ||
          event.key.toLowerCase() !== "k" || event.defaultPrevented) return;
      event.preventDefault();
      // Native toggle events can coalesce across an immediate close and reopen.
      if (menu && !menu.open) {
        setQuery("");
        menu.open = true;
      }
      field.focus();
      field.select();
    }
    function reset() {
      if (!menu?.open) setQuery("");
    }
    window.addEventListener("keydown", shortcut);
    menu?.addEventListener("toggle", reset);
    return () => {
      window.removeEventListener("keydown", shortcut);
      menu?.removeEventListener("toggle", reset);
    };
  }, []);

  return (
    <div className="workspace-index" onKeyDown={(event) => {
      if (event.key === "Escape" && !onSelect) {
        setQuery("");
        input.current?.focus();
        return;
      }
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      if (!["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
      const links = [...event.currentTarget.querySelectorAll("a")];
      if (event.key === "Enter") {
        if (event.target === input.current && filtered) {
          event.preventDefault();
          links[0]?.click();
        }
        return;
      }
      event.preventDefault();
      const targets = [input.current, ...links];
      const index = targets.indexOf(event.target as HTMLAnchorElement);
      const delta = event.key === "ArrowUp" ? -1 : 1;
      targets[(index + delta + targets.length) % targets.length]?.focus();
    }}>
      <label className="index-search">
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="8.5" cy="8.5" r="5.75" /><path d="m13 13 4.5 4.5" />
        </svg>
        <input ref={input} type="search" aria-label="Find a workspace" placeholder="Find a workspace or task" maxLength={80}
          value={query} onChange={(event) => setQuery(event.target.value)} />
        <kbd aria-hidden="true">⌘ / Ctrl K</kbd>
      </label>
      <div className={onSelect ? "index-groups" : "directory-links"}>
        {results.map(({ title, links }) => (
          <div className={onSelect ? "index-group" : "directory-group"} key={title}>
            <Heading>{title}</Heading>
            {onSelect && !filtered && title === "Geography" && (
              // A full navigation restores the studio's content policy.
              // eslint-disable-next-line @next/next/no-html-link-for-pages
              <a href="/"><WorkspaceIcon href="/" />Home</a>
            )}
            {links.map(({ href, label }) =>
              // Crossing the native launcher's boundary requires the destination document's CSP.
              onSelect && (active === "/gaming-simulation") === (href === "/gaming-simulation") ? (
                <Link key={href} href={nativeMenu ? `${href}#${switcherId}` : href}
                  prefetch={false} onNavigate={onSelect}
                  aria-current={active === href ? "page" : undefined}>
                  <WorkspaceIcon href={href} />{label}
                </Link>
              ) : (
                <a href={href} key={href}><WorkspaceIcon href={href} />{label}</a>
              )
            )}
          </div>
        ))}
      </div>
      {filtered && <p role="status" className="index-count">
        {results.length ? count === 1 ? "1 matching tool" : count + " matching tools" : "No matching tools. Try a task like “compare” or “route”."}
      </p>}
    </div>
  );
}
