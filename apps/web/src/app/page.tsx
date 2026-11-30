import Link from "next/link";
import Image from "next/image";
import { AtlasPlate } from "@/components/atlas-plate";
import { ProjectGallery, MapFeature } from "@/components/project-plates";
import { companions } from "@/lib/companion-apps";

export default function Home() {
  return (
    <>
      <section className="survey-index wrap" aria-labelledby="index-title">
        <div className="survey-intro">
          <p className="eyebrow">Geospatial engineering studio</p>
          <h1 id="index-title">
            The spatial <br />
            workbench.
          </h1>
          <p>
            Explore street-level inventories, review satellite detections and
            simulate journeys through mapped environments.
          </p>
          <a className="button primary" href="/map" aria-label="Open maps">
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
        <div>
          <p className="eyebrow">Platform</p>
          <h2 id="workspace-heading">Workspaces</h2>
        </div>
        <div className="directory-links">
          {[
            {
              href: "/maps/realworld-simulation",
              label: "RealWorld Simulation",
            },
            ...companions,
          ].map((tool) => (
            <a key={tool.href} href={tool.href}>
              {tool.label}
              <span aria-hidden="true">↗</span>
            </a>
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
        <ProjectGallery />
        <MapFeature />
      </section>
      <section className="wrap sample-section">
        <div>
          <p className="eyebrow">Interactive sample</p>
          <h2>Footprint comparison</h2>
          <p>
            Switch between the illustration, reference outlines and candidate
            geometry.
          </p>
          <Link className="text-link" href="/platform">
            Open review exercise
          </Link>
        </div>
        <AtlasPlate />
      </section>
    </>
  );
}
