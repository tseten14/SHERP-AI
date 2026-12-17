/**
 * Searchable file catalog for reviewers and developers.
 * Shares `docs/codebase-catalog.json` with docs/FILE_REFERENCE.md.
 */
import { useMemo, useState } from "react";
import catalog from "../../../docs/codebase-catalog.json";

export default function CodebaseGuide() {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const groups = useMemo(
    () =>
      catalog.groups
        .map((group) => ({
          ...group,
          files: group.files.filter((file) =>
            `${group.title} ${file.path} ${file.purpose}`.toLowerCase().includes(query)
          ),
        }))
        .filter((group) => group.files.length > 0),
    [query]
  );
  const count = groups.reduce((total, group) => total + group.files.length, 0);

  return (
    <div className="codebase-guide">
      <p>
        Each file has a plain-language purpose. Search by filename or task (scan, export, grid, agent).
        Tests verify behavior after changes; they are listed in the catalog for discoverability.
      </p>
      <label htmlFor="codebase-search">Find a file or task</label>
      <input
        id="codebase-search"
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="e.g. paint, city_scan, export"
      />
      <p role="status">{count} files match.</p>
      {groups.map((group) => (
        <details key={group.title} open={query ? true : undefined}>
          <summary>
            {group.title} ({group.files.length})
          </summary>
          <p>{group.description}</p>
          <table className="docs-api-table">
            <thead>
              <tr>
                <th>File</th>
                <th>What it does</th>
              </tr>
            </thead>
            <tbody>
              {group.files.map((file) => (
                <tr key={file.path}>
                  <td>
                    <code>{file.path}</code>
                  </td>
                  <td>{file.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
      {count === 0 && <p>Try a broader term or part of a path.</p>}
    </div>
  );
}