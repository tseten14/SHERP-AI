import Link from "next/link";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/capabilities",
  "Capabilities",
  "Scope a footprint review, energy evidence workflow or remote-sensing evaluation.",
);

const offers = [
  {
    name: "Footprint review",
    input:
      "A reference layer, a defined area, permissioned imagery and a reviewer who knows the area.",
    output:
      "A candidate layer, a review log and a GIS export with agreed fields and coordinate system.",
    href: "/work/molokai-footprints",
    project: "Building-footprint gap review",
  },
  {
    name: "Energy evidence and policy data",
    input:
      "A policy question, source documents, selected reporting years and one geographic scope.",
    output:
      "A source-linked view with documented units, sector rules and gaps in coverage.",
    href: "/work/ndc-data-explorer",
    project: "Energy policy data explorer",
  },
  {
    name: "Remote-sensing evaluation",
    input:
      "Paired imagery or field observations, capture conditions, usage rights and a comparison protocol.",
    output:
      "An evaluation plan and documented findings for the study sample. The RGB-to-thermal work is exploratory.",
    href: "/work/thermalpredict-ai",
    project: "RGB-to-thermal research",
  },
];

export default function CapabilitiesPage() {
  return (
    <section className="page wrap">
      <p className="eyebrow">Capabilities</p>
      <h1>What we can build with you.</h1>
      <p className="page-lede">
        Start with one decision, the evidence available and the person who will
        review it.
      </p>
      <div className="method-list">
        {offers.map((offer) => (
          <section className="two-column" key={offer.name}>
            <div>
              <h2>{offer.name}</h2>
              <Link className="text-link" href={offer.href}>
                {offer.project}
              </Link>
            </div>
            <div>
              <p>
                <strong>Bring</strong> {offer.input}
              </p>
              <p>
                <strong>Receive</strong> {offer.output}
              </p>
            </div>
          </section>
        ))}
      </div>
      <Link className="button primary" href="/contact">
        Discuss a pilot
      </Link>
    </section>
  );
}
