import Image from "next/image";
import { FootprintDrawing } from "./footprint-map";

const layers = [
  { value: "terrain", label: "Terrain illustration" },
  { value: "reference", label: "Reference only" },
  { value: "candidates", label: "Show candidates" },
] as const;

export function AtlasPlate() {
  return (
    <figure className="atlas-plate">
      <div className="plate-header">
        <strong className="terrain-view">Fictional terrain study</strong>
        <strong className="map-view">Building footprint review</strong>
        <span className="terrain-view">Generated illustration</span>
        <span className="map-view">Synthetic sample</span>
      </div>
      <fieldset className="plate-layers">
        <legend>Atlas view</legend>
        {layers.map(({ value, label }) => (
          <label key={value}>
            <input
              type="radio"
              name="atlas-layer"
              value={value}
              defaultChecked={value === "terrain"}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <div className="plate-drawing">
        <div className="plate-artwork terrain-view">
          <picture>
            <source
              media="(max-width: 570px)"
              srcSet="/art/fictional-relief-small.webp"
            />
            <Image
              src="/art/fictional-relief.webp"
              alt="Illustration of a carved terrain model with layered ridges, a bay, wind turbines, and miniature buildings"
              width={1080}
              height={720}
              fetchPriority="high"
              loading="eager"
              unoptimized
            />
          </picture>
        </div>
        <div className="map-view">
          <FootprintDrawing />
          <div className="plate-scan" aria-hidden="true" />
        </div>
        <div className="plate-reticle" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
      <figcaption className="plate-caption">
        <p className="terrain-view">Concept art of an invented landscape</p>
        <ul className="legend map-view">
          <li>
            <i className="swatch" aria-hidden="true" />
            Reference outlines
          </li>
          <li>
            <i className="swatch swatch-candidate" aria-hidden="true" />
            Sample candidates
          </li>
        </ul>
        <p className="map-view">Fictional site and geometry</p>
      </figcaption>
    </figure>
  );
}
