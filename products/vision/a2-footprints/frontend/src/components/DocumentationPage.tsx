/**
 * In-app documentation: user workflow, architecture summary, and searchable codebase catalog.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import "./documentation.css";
import CodebaseGuide from "./CodebaseGuide";

interface Props {
  onClose: () => void;
}

const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "workflow", label: "Scan and review" },
  { id: "layers", label: "Layers and QA" },
  { id: "exports", label: "Exports and frame" },
  { id: "architecture", label: "Architecture" },
  { id: "development", label: "Development" },
  { id: "codebase", label: "Codebase catalog" },
];

export default function DocumentationPage({ onClose }: Props) {
  const [active, setActive] = useState(SECTIONS[0].id);
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    const headings = SECTIONS.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    observerRef.current?.disconnect();
    observerRef.current = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target.id) setActive(visible[0].target.id);
      },
      { rootMargin: "-20% 0px -60% 0px", threshold: [0, 0.25, 0.5] }
    );
    for (const el of headings) observerRef.current.observe(el);
    return () => observerRef.current?.disconnect();
  }, []);

  const jump = useCallback((id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setActive(id);
  }, []);

  return (
    <main className="docs-page page">
      <div className="docs-layout">
        <nav className="docs-toc" aria-label="Documentation sections">
          <button type="button" className="button primary" onClick={onClose}>
            Back to map
          </button>
          <ol>
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className={`toc-link${active === s.id ? " active" : ""}`}
                  onClick={() => jump(s.id)}
                >
                  {s.label}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <article className="docs-article">
          <h1 id="overview">Ann Arbor building footprints</h1>
          <p>
            Satellite CV (SAM 3) plus human review to produce confirmed building outlines inside Ann
            Arbor city limits. Data lives in local PostGIS; the map runs at{" "}
            <code>http://127.0.0.1:5181</code>.
          </p>

          <h2 id="workflow">Scan and review</h2>
          <ol>
            <li>
              <strong>Scan tab</strong> — place a square, run multi-scan, paint a roof, or use{" "}
              <strong>Scan Grid</strong> for the full 500 m city grid.
            </li>
            <li>
              <strong>Review tab</strong> — accept (Y) or reject (N) pending outlines; undo and skip
              with keyboard shortcuts or the on-map touch bar.
            </li>
            <li>
              <strong>Edit footprints</strong> — merge (Shift+click), split along a line, circle
              erase, or delete.
            </li>
          </ol>

          <h2 id="layers">Layers and QA</h2>
          <ul>
            <li>Study layers: scan grid (green cells), Microsoft baseline, gap and missing-candidate QA.</li>
            <li>Manually painted roofs use a separate approval layer (yellow).</li>
            <li>Grid review mode colors cells green, purple, yellow, or blue for section QA.</li>
            <li>Find overlaps — duplicate pairs in the current map view.</li>
          </ul>

          <h2 id="exports">Exports and frame</h2>
          <p>
            <strong>Layers</strong> or <strong>Database</strong> download GeoJSON, GeoPackage, File
            Geodatabase, CSV, and household CSV. Use <strong>Rebuild sampling frame</strong> after large
            confirm batches. Offline: <code>scripts/data/export_dataset.py</code>.
          </p>
          <p>
            Markdown guides in the repo: <code>docs/HOW_IT_WORKS.md</code>,{" "}
            <code>docs/ARCHITECTURE.md</code>, <code>docs/DEVELOPMENT.md</code>.
          </p>

          <h2 id="architecture">Architecture</h2>
          <pre className="docs-diagram">{`Browser (5181) → Review API (8011) → PostGIS
                      ↘ SAM 3 worker (8012)`}</pre>
          <p>
            The review API owns all database access. The model worker only returns polygons in image
            space. See <code>docs/ARCHITECTURE.md</code> for module boundaries.
          </p>

          <h2 id="development">Development</h2>
          <ul>
            <li>
              <code>npm run setup</code> then <code>npm run dev</code>
            </li>
            <li>
              <code>npm run docs:sync</code> after editing <code>docs/codebase-catalog.json</code>
            </li>
            <li>
              Scripts layout: <code>scripts/README.md</code> (dev, database, data, scan, qa, checks)
            </li>
          </ul>

          <h2 id="codebase">Codebase catalog</h2>
          <p>
            Search every authored source file. The same JSON drives <code>docs/FILE_REFERENCE.md</code>{" "}
            and <code>docs/API_REFERENCE.md</code> (85 HTTP routes).
          </p>
          <CodebaseGuide />
        </article>
      </div>
    </main>
  );
}