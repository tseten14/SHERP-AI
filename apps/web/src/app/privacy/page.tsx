import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/privacy",
  "Privacy",
  "How SherpAI handles map routing data and browser-only preview state.",
);

export default function PrivacyPage() {
  return (
    <section className="page wrap">
      <h1>Privacy notice</h1>
      <div className="legal-copy">
        <h2>MAP trajectories and routing</h2>
        <p>
          MAP reads uploaded tracks in your browser. Choosing Match to roads
          sends the ordered coordinates to our server and the configured
          Valhalla routing service. Tour planning sends stop coordinates for
          routing. The application keeps no database of tracks or stops.
        </p>
        <h2>Ask SherpAI</h2>
        <p>
          When you send a question, SherpAI sends it, up to three recent exchanges,
          and the name of the current page to OpenAI along with site documentation.
          The assistant does not read your map, uploads, or account fields.
          Keep passwords and private data out of chat. Clear chat removes the
          conversation from this page. SherpAI does not save a transcript on
          the server and requests that OpenAI disable response storage.
        </p>
        <h2>Public preview</h2>
        <p>
          The footprint preview keeps decisions in the current browser page.
        </p>
      </div>
    </section>
  );
}
