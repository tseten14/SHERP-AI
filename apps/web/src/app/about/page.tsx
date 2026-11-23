import Link from "next/link";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/about",
  "About",
  "A founder-led studio for geospatial engineering, energy data and reviewable software.",
);

export default function AboutPage() {
  return (
    <section className="page wrap">
      <p className="eyebrow">About SHERP-AI</p>
      <h1>A founder-led geospatial studio.</h1>
      <p className="page-lede">
        SHERP-AI brings geospatial engineering, energy data and applied research
        into software that reviewers can inspect and GIS teams can carry
        forward.
      </p>
      <div className="two-column">
        <section>
          <h2>How we work with partners</h2>
          <p>
            We start with the people who need to use the output. A pilot defines
            who reviews the evidence, what they need to see, and which files or
            tools they can use after handover.
          </p>
          <Link className="text-link" href="/approach">
            Read our approach
          </Link>
        </section>
        <aside className="source-panel">
          <h2>See the work</h2>
          <p>
            Case studies document what the founder contributed, the role of
            project sources and the limits of the available evidence.
          </p>
          <Link className="text-link" href="/work">
            Browse case studies
          </Link>
        </aside>
      </div>
    </section>
  );
}
