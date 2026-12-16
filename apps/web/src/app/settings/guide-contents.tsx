"use client";

import { useRef, useState } from "react";

type Section = { id: string; label: string };
type Match = Section & { excerpt?: string };

// Index the rendered text only when someone searches. This keeps a second copy
// of the guides out of the page payload and excludes Markdown and link URLs.
function sectionText(id: string) {
  const parts: string[] = [];
  let block = document.getElementById(id)?.nextElementSibling;
  while (block && block.tagName !== "H2") {
    const cells = block.querySelectorAll("li, th, td");
    if (cells.length) {
      for (const cell of cells) parts.push(cell.textContent ?? "");
    } else {
      parts.push(block.textContent ?? "");
    }
    block = block.nextElementSibling;
  }
  return parts.join(" ").replace(/\s+/g, " ");
}

export function GuideContents({ sections }: { sections: Section[] }) {
  const index = useRef(new Map<string, string>());
  const [matches, setMatches] = useState<Match[]>(sections);

  function search(value: string) {
    const query = value.trim().toLowerCase().replace(/\s+/g, " ");
    const titles: Match[] = [];
    const body: Match[] = [];
    for (const section of sections) {
      if (section.label.toLowerCase().includes(query)) {
        titles.push(section);
        continue;
      }
      const text = index.current.get(section.id) ?? sectionText(section.id);
      index.current.set(section.id, text);
      const offset = text.toLowerCase().indexOf(query);
      if (offset < 0) continue;
      const start = Math.max(0, offset - 24);
      const end = offset + query.length + 36;
      const excerpt =
        (start ? "…" : "") +
        text.slice(start, end) +
        (end < text.length ? "…" : "");
      body.push({ ...section, excerpt });
    }
    setMatches([...titles, ...body]);
  }

  return (
    <nav
      className="settings-card settings-contents"
      aria-labelledby="guide-contents"
    >
      <h2 id="guide-contents">On this page</h2>
      <input
        type="search"
        placeholder="Find a section or phrase"
        aria-label="Find a section"
        aria-controls="guide-matches"
        onChange={(event) => search(event.target.value)}
      />
      <ul id="guide-matches">
        {matches.map(({ id, label, excerpt }) => (
          <li key={id}>
            <a href={"#" + id}>
              {label}
              {excerpt && <span className="settings-excerpt">{excerpt}</span>}
            </a>
          </li>
        ))}
      </ul>
      {!matches.length && <p role="status">No matching sections.</p>}
    </nav>
  );
}
