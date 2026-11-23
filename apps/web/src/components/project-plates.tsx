import Link from "next/link";
import { featuredProjects, type ProjectSlug } from "@sherpai/content";
import { FootprintDrawing } from "./footprint-map";

export function ProjectPlate({ slug }: { slug: ProjectSlug }) {
  switch (slug) {
    case "molokai-footprints":
      return (
        <div className="project-plate project-plate-map">
          <FootprintDrawing />
          <span className="plate-tag">Synthetic footprints</span>
        </div>
      );
    case "ndc-data-explorer":
      return (
        <div className="project-plate project-plate-policy">
          <div className="policy-sheet policy-sheet-first">
            <strong>Policy target</strong>
            <span />
            <span />
            <span />
            <span />
          </div>
          <div className="policy-sheet policy-sheet-second">
            <strong>Emissions estimate</strong>
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="policy-join" aria-hidden="true">
            <i />
          </div>
          <span className="plate-tag">Method diagram</span>
        </div>
      );
    case "thermalpredict-ai":
      return (
        <div className="project-plate project-plate-thermal">
          <div className="thermal-tile thermal-rgb">
            <div className="thermal-roof" />
            <strong>RGB input</strong>
          </div>
          <div className="thermal-tile thermal-output">
            <div className="thermal-roof" />
            <strong>Predicted output</strong>
          </div>
          <span className="plate-tag">Schematic · no measurements</span>
        </div>
      );
    default:
      return null;
  }
}

export function FeaturedProjects({
  heading = "h3",
}: {
  heading?: "h2" | "h3";
}) {
  const Heading = heading;
  return (
    <div className="project-gallery">
      {featuredProjects.map((project) => (
        <article className="project-feature" key={project.slug}>
          <ProjectPlate slug={project.slug} />
          <div className="project-feature-copy">
            <p className="data-label">{project.status}</p>
            <Heading>
              <Link href={`/work/${project.slug}`}>{project.title}</Link>
            </Heading>
            <p>{project.summary}</p>
          </div>
        </article>
      ))}
    </div>
  );
}
