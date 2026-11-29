import Link from "next/link";
import { AtlasPlate } from "@/components/atlas-plate";
import { FeaturedProjects, MapFeature } from "@/components/project-plates";

export default function Home() {
  return (
    <>
      <section className="atlas-hero">
        <div className="wrap atlas-hero-inner">
          <div className="atlas-intro">
            <p className="eyebrow">Geospatial &amp; energy-data studio</p>
            <h1>
              Better maps
              <br className="atlas-line-break" /> start with <em>evidence.</em>
            </h1>
            <p className="lede">
              SHERP-AI helps government, development and GIS teams build
              reviewable maps, energy data tools and GIS-ready outputs.
            </p>
            <div className="hero-actions">
              <Link className="button primary" href="/contact">
                Discuss a pilot
              </Link>
              <Link className="text-link" href="/work">
                Explore the work
              </Link>
            </div>
          </div>
          <AtlasPlate />
        </div>
      </section>
      <section className="wrap section" aria-labelledby="work-title">
        <div className="section-head">
          <h2 id="work-title">Selected work</h2>
          <Link className="text-link" href="/work">
            All projects
          </Link>
        </div>
        <FeaturedProjects />
        <MapFeature />
      </section>
    </>
  );
}
