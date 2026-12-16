import Link from "next/link";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/privacy",
  "Privacy",
  "What SherpAI saves on your device and what it sends to the site and its services.",
);

export default function PrivacyPage() {
  return (
    <section className="page wrap">
      <h1>Privacy notice</h1>
      <div className="legal-copy">
        <h2>Accounts and sign-in</h2>
        <p>
          SherpAI stores your username and a salted password hash. When you sign
          in, your browser receives a session cookie that lasts up to seven
          days. Open{" "}
          <Link className="text-link" href="/settings">
            Settings
          </Link>{" "}
          to check the expiry or sign out of this session. Sign out before
          leaving a shared computer.
        </p>
        <h2>Maps, search and navigation</h2>
        <p>
          Online place search can send your search text to Photon. Map and
          imagery providers receive requests for the areas you view. For online
          directions, SherpAI sends your start and destination coordinates,
          travel profile and any point to avoid to the configured Valhalla
          routing service.
        </p>
        <p>
          Navigation can send a trip summary and simulated object detections to
          SherpAI. The site records them in its map database only when the
          operator has enabled run recording. Saved driving scenes and property
          favorites can remain in your browser after you sign out.
        </p>
        <h2>Gaming Simulation on a local Mac</h2>
        <p>
          Free Roam uses the installed world and saves game preferences on the
          Mac. When you choose Play here, the tab stores a temporary session
          token so it can reconnect to the local game.
        </p>
        <h2>Files and connected tools</h2>
        <p>
          Validating a dataset sends the file to the configured ingestion
          service. SherpAI includes your username with requests to its Mapping
          services. Choosing Send map center shares the coordinates with the
          selected analysis tool.
        </p>
        <p>
          On a local installation, Geo-Video processes recordings on the same
          computer. Check exported clips for visible faces, plates and location
          details before sharing. Deleting a job leaves your original file and
          any copies you downloaded on your device.
        </p>
        <h2>Property enquiries</h2>
        <p>
          When enquiries are enabled, submitting the form saves the property,
          your name, email address, optional phone number and message on the
          server. The site uses an account identifier to limit repeat
          submissions.
        </p>
        <h2>Ask SherpAI</h2>
        <p>
          When you send a question, SherpAI sends it, up to three recent
          exchanges, and the name of the current page to OpenAI along with site
          documentation. The assistant does not read your map, uploads, or
          account fields. Keep passwords and private data out of chat. Clear
          chat removes the conversation from this page. SherpAI does not save a
          transcript on the server and requests that OpenAI disable response
          storage.
        </p>
        <h2>Footprint review preview</h2>
        <p>
          The preview keeps decisions in the current page. Export a CSV before
          leaving or reloading if you need a copy.
        </p>
      </div>
    </section>
  );
}
