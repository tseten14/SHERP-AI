import Link from "next/link";
import { connection } from "next/server";
import { PilotForm } from "@/components/pilot-form";
import { approvedAddress, deliveryConfig } from "@/lib/inquiry-delivery";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/contact",
  "Discuss a pilot",
  "Tell SHERP-AI about the decision, geography or dataset you want to work on.",
);

export default async function ContactPage() {
  await connection();
  const config = deliveryConfig();
  const fallback = approvedAddress(process.env.INQUIRY_PUBLIC_EMAIL);
  return (
    <section className="page wrap">
      <p className="eyebrow">Contact</p>
      <h1>Discuss a pilot.</h1>
      <p className="page-lede">
        Tell us what your team needs to decide and what data you have so far.
      </p>
      <div className="two-column">
        <div>
          {config ? (
            <PilotForm testMode={config.mode === "test"} />
          ) : (
            <div className="form-message">
              <h2>Online inquiries are unavailable</h2>
              {fallback ? (
                <p>
                  <a href={`mailto:${fallback}`}>Email SHERP-AI</a> with a short
                  description and a reply address.
                </p>
              ) : (
                <p>A contact channel will be listed here when it is ready.</p>
              )}
            </div>
          )}
        </div>
        <aside className="contact-context">
          <h2>What happens next</h2>
          <p>
            When the inquiry reaches the studio, we’ll use your reply address to
            follow up about your question, available data and what a small pilot
            could deliver.
          </p>
          <Link className="text-link" href="/privacy">
            How we handle inquiries
          </Link>
        </aside>
      </div>
    </section>
  );
}
