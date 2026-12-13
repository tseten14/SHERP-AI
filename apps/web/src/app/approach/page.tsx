import Link from "next/link";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/approach",
  "Approach",
  "How SherpAI scopes an evidence review and hands off a useful map or dataset.",
);

export default function ApproachPage() {
  return (
    <section className="page wrap">
      <p className="eyebrow">Approach</p>
      <h1>From source data to review</h1>
      <p className="page-lede">
        Decide what the output needs to support before choosing a dataset, model
        or interface.
      </p>
      <div className="two-column">
        <div className="method-list review-steps">
          <section>
            <h2>Agree on the evidence</h2>
            <p>
              Document the area, source dates, allowed uses, missing fields and
              any data your team needs to keep private. Define what counts as a
              usable result.
            </p>
          </section>
          <section>
            <h2>Design the review</h2>
            <p>
              Give reviewers an explicit way to verify a source passage, accept
              a shape or flag a value. Agree on how to check a sample and
              describe uncertainty.
            </p>
          </section>
          <section>
            <h2>Hand off the work</h2>
            <p>
              Deliver outputs in agreed formats with the source register,
              transformations, review decisions and steps for reproducing or
              updating the result.
            </p>
          </section>
        </div>
        <aside className="source-panel">
          <h2>Try the review step</h2>
          <p>
            Compare two layers, make a decision and inspect the resulting sample
            CSV.
          </p>
          <Link className="text-link" href="/platform">
            Open the footprint preview
          </Link>
        </aside>
      </div>
    </section>
  );
}
