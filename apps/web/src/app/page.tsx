import Link from "next/link";
import Image from "next/image";
import { ProjectGallery } from "@/components/project-plates";
import { analysisToolsEnabled, companions } from "@/lib/companion-apps";
import { workspaceGroups } from "@/lib/workspace-directory";

export default function Home() {
  return (
    <>
      <section className="survey-index wrap" aria-labelledby="index-title">
        <div className="survey-intro">
          <p className="eyebrow">Geospatial engineering studio</p>
          <h1 id="index-title">The spatial workbench.</h1>
          <p>
            {analysisToolsEnabled
              ? "Explore street-level inventories, review satellite detections and simulate journeys through mapped environments."
              : "Explore street-level inventories and simulate journeys through mapped environments."}
          </p>
          <a className="button primary" href="/map">
            Open Explore Map <span aria-hidden="true">↗</span>
          </a>
        </div>
        <figure className="inventory-plate">
          <div className="inventory-head">
            <strong>Ann Arbor</strong>
            <span>Michigan, US</span>
          </div>
          <div className="inventory-map">
            <Image
              src="/art/ann-arbor-inventory.webp"
              width={1440}
              height={840}
              alt="Ann Arbor street network and surveyed trees, centered on downtown"
              loading="eager"
              fetchPriority="high"
              unoptimized
            />
            <span className="inventory-scale">500 m</span>
          </div>
          <figcaption>
            <span className="inventory-key">Roads</span>
            <span className="inventory-key tree">Street trees</span>
            <a href="/map-licenses/credits.html">
              © OpenStreetMap · City of Ann Arbor
            </a>
          </figcaption>
        </figure>
      </section>
      <section
        className="workspace-directory wrap"
        aria-labelledby="workspace-heading"
      >
        <h2 id="workspace-heading">Workspaces</h2>
        <div className="directory-links">
          {workspaceGroups(companions).map((group) => (
            <section
              key={group.title}
              className="directory-group"
              aria-label={group.title}
            >
              <h3>{group.title}</h3>
              <ul>
                {group.links.map((tool) => (
                  <li key={tool.href}>
                    <a href={tool.href}>
                      {tool.label}
                      <span aria-hidden="true">↗</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </section>
      <section className="wrap section" aria-labelledby="work-title">
        <div className="section-head">
          <h2 id="work-title">Selected work</h2>
          <Link className="text-link" href="/work">
            All projects
          </Link>
        </div>
        <ProjectGallery includeMapFeature />
      </section>
    </>
  );
}
