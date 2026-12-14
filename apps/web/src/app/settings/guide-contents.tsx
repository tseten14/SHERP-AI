"use client";

import { useState } from "react";

export function GuideContents({ sections }: { sections: { id: string; label: string }[] }) {
  const [query, setQuery] = useState("");
  const matches = sections.filter(({label}) => label.toLowerCase().includes(query.toLowerCase().trim()));
  return (
    <nav className="settings-card settings-contents" aria-labelledby="guide-contents">
      <h2 id="guide-contents">On this page</h2>
      <input type="search" placeholder="Find a section" aria-label="Find a section"
        value={query} onChange={event => setQuery(event.target.value)} />
      <ul>
        {matches.map(({ id, label }) => (
          <li key={id}><a href={"#" + id}>{label}</a></li>
        ))}
      </ul>
      {!matches.length && <p role="status">No matching sections.</p>}
    </nav>
  );
}
