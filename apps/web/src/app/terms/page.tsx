import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/terms",
  "Terms of use",
  "Draft website terms.",
  { noIndex: true },
);

export default function TermsPage() {
  return (
    <section className="page wrap">
      <p className="eyebrow">Draft for review</p>
      <h1>Terms of use</h1>
      <div className="legal-copy">
        <p>
          Where a public demo uses fictional or modeled data, its label
          describes how to interpret the output. Projects and pilots have
          separate terms for data use and delivery.
        </p>
        <p>Website terms are pending legal review.</p>
      </div>
    </section>
  );
}
