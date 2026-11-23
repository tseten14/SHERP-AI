import Link from "next/link";
import { AtlasPlate } from "@/components/atlas-plate";
import { FeaturedProjects } from "@/components/project-plates";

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
        <article className="work-row">
          <p className="data-label">Interactive mapping</p>
          <h3>
            <a href="/map">MAP · Ann Arbor</a>
          </h3>
          <p>
            Match a GPS trace to Ann Arbor streets, compare delivery tours, or
            follow a simulated vehicle and its sensor view in 3D.
          </p>
        </article>
      </section>
      <section className="studio-band section">
        <div className="wrap pilot-band">
          <div>
            <h2>Start with one area and one decision.</h2>
            <p>
              Bring a map layer, energy dataset or policy document. We can
              define a review method and a handoff your team can inspect.
            </p>
            <Link className="button primary" href="/contact">
              Discuss a pilot
            </Link>
          </div>
          <ul className="link-list">
            <li>
              <Link href="/audiences/government">
                Government and energy agencies
              </Link>
            </li>
            <li>
              <Link href="/audiences/development">
                Development organizations
              </Link>
            </li>
            <li>
              <Link href="/audiences/mapping">Mapping and GIS teams</Link>
            </li>
          </ul>
        </div>
      </section>
    </>
  );
}
