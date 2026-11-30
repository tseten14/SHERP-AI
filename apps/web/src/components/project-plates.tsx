import Link from "next/link";
import { publishedProjects, type ProjectSlug } from "@sherpai/content";
import { useId } from "react";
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
    case "cv-scan-satellite":
      return (
        <div className="project-plate project-plate-scan">
          <div className="scan-window" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <span className="plate-tag">Segmentation schematic</span>
        </div>
      );
    case "ann-arbor-footprints":
      return (
        <div className="project-plate project-plate-map">
          <FootprintDrawing selected="C02" />
          <span className="plate-tag">Illustrative footprint review</span>
        </div>
      );
    case "traffic-routing":
      return (
        <div className="project-plate project-plate-route">
          <RoadDrawing />
          <span className="plate-tag">Simulated route</span>
        </div>
      );
  }
}

function RoadDrawing({ mapFeature = false }: { mapFeature?: boolean }) {
  const gridId = useId();
  return (
    <svg
      viewBox="0 0 960 420"
      preserveAspectRatio={mapFeature ? "xMidYMid meet" : "xMidYMid slice"}
      aria-hidden="true"
    >
      <defs>
        <pattern
          id={gridId}
          width="40"
          height="40"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M40 0H0V40"
            fill="none"
            stroke="#96ad98"
            strokeOpacity=".3"
          />
        </pattern>
      </defs>
      <rect width="960" height="420" fill="#e9ebdc" />
      <rect width="960" height="420" fill={`url(#${gridId})`} />
      <g fill="#c2c3aa" stroke="#788e7c" strokeWidth="2">
        <path d="M65 65h130v80H65zM245 55h96v112h-96zM394 77h150v72H394zM605 50h120v92H605zM778 75h126v105H778z" />
        <path d="M83 230h115v116H83zM257 244h136v88H257zM456 211h93v134h-93zM623 242h131v94H623zM805 229h96v118h-96z" />
      </g>
      <g
        fill="none"
        stroke="#fafbf4"
        strokeWidth="22"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M-20 190 120 174 252 198 357 175 482 188 601 168 740 191 986 154" />
        <path d="M222-20 238 92 227 176 253 260 245 440" />
        <path d="M565-20 552 105 579 181 565 273 588 440" />
        <path d="M-20 378 170 350 320 373 465 357 625 382 780 357 985 378" />
      </g>
      <path
        d="M-20 190 120 174 252 198 357 175 482 188 601 168 740 191 986 154"
        fill="none"
        stroke="#233d2e"
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M-20 190 120 174 252 198 357 175 482 188 601 168 740 191 844 176"
        fill="none"
        stroke="#d8f360"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="120"
        cy="174"
        r="12"
        fill="#fffdf6"
        stroke="#233d2e"
        strokeWidth="5"
      />
      <circle
        cx="844"
        cy="176"
        r="14"
        fill="#d8f360"
        stroke="#233d2e"
        strokeWidth="5"
      />
      {mapFeature && (
        <g transform="translate(30 22)">
          <rect width="220" height="46" rx="3" fill="#16261d" />
          <text
            x="18"
            y="30"
            fill="#f7faee"
            fontFamily="sans-serif"
            fontSize="18"
            fontWeight="700"
          >
            MAP · ANN ARBOR
          </text>
        </g>
      )}
      <g transform="translate(760 305)">
        <rect
          width="170"
          height="76"
          rx="3"
          fill="#fffdf6"
          stroke="#a2b4a6"
          strokeWidth="2"
        />
        <path
          d="M18 48 46 29 72 44 102 19 148 36"
          fill="none"
          stroke="#233d2e"
          strokeWidth="3"
        />
        <circle
          cx="102"
          cy="19"
          r="5"
          fill="#d8f360"
          stroke="#233d2e"
          strokeWidth="2"
        />
      </g>
    </svg>
  );
}

const MAP_PROMO_TITLE = "MAP · Ann Arbor";

function compareGalleryTitle(a: string, b: string) {
  return a.localeCompare(b, undefined, { sensitivity: "base" });
}

export function MapFeature() {
  return (
    <article className="project-feature">
      <div
        className="project-plate project-plate-navigation"
        aria-hidden="true"
      >
        <RoadDrawing mapFeature />
        <span className="plate-tag">Illustrative interface</span>
      </div>
      <div className="project-feature-copy">
        <p className="data-label">Interactive mapping</p>
        <h3>
          {/* Load the MAP document so its tile and worker policy applies. */}
          <a href="/map">{MAP_PROMO_TITLE}</a>
        </h3>
        <p>
          Inspect the city inventory, compare routes or follow a simulated
          vehicle and its sensor view in 3D.
        </p>
      </div>
    </article>
  );
}

export function ProjectGallery({
  heading = "h3",
  includeMapFeature = false,
}: {
  heading?: "h2" | "h3";
  includeMapFeature?: boolean;
}) {
  const Heading = heading;
  const items = [
    ...publishedProjects.map((project) => ({
      key: project.slug,
      title: project.title,
      node: (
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
      ),
    })),
    ...(includeMapFeature
      ? [
          {
            key: "map-feature",
            title: MAP_PROMO_TITLE,
            node: <MapFeature key="map-feature" />,
          },
        ]
      : []),
  ].sort((a, b) => compareGalleryTitle(a.title, b.title));

  return <div className="project-gallery">{items.map((item) => item.node)}</div>;
}
