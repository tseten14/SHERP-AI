import { FootprintReview } from "@/components/site/footprint-review";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/platform",
  "Footprint review preview",
  "Compare sample map layers, record a review decision and inspect the resulting CSV.",
  { noIndex: true },
);

export default function PlatformPage() {
  return (
    <section className="page wrap">
      <p className="eyebrow">Interactive preview</p>
      <h1>Review a building footprint.</h1>
      <p className="page-lede">
        Compare the reference and candidate layers, inspect a sample outline,
        then record a decision and export it. This browser-only exercise uses
        fictional geometry. Decisions reset when you leave or reload.
      </p>
      <FootprintReview />
    </section>
  );
}
