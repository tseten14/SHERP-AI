import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/privacy",
  "Privacy",
  "How SHERP-AI handles messages and uses service providers to deliver inquiries.",
);

export default function PrivacyPage() {
  return (
    <section className="page wrap">
      <h1>Privacy notice</h1>
      <div className="legal-copy">
        <h2>Pilot inquiries</h2>
        <p>
          When the live form is enabled, it sends your name, reply email and
          project description to Resend so the message can reach the studio’s
          inquiry mailbox. We use this information to respond and discuss your
          project. Keep confidential or personal records out of your
          description.
        </p>
        <h2>Storage and request logs</h2>
        <p>
          The website has no inquiry database. Resend processes the message and
          the recipient mailbox can retain it. Rate limiting uses short-lived
          counters in Upstash, including a keyed digest of the reply address.
          The counters expire after 15 minutes. The application logs a request
          reference and outcome, without the inquiry contents.
        </p>
        <h2>MAP trajectories and routing</h2>
        <p>
          MAP reads uploaded tracks in your browser. Choosing Match to roads
          sends the ordered coordinates to our server and the configured
          Valhalla routing service. Tour planning sends stop coordinates for
          routing. The application keeps no database of tracks or stops.
        </p>
        <h2>Public preview</h2>
        <p>
          The footprint preview keeps decisions in the current browser page. In
          local inquiry test mode, the server simulates delivery without sending
          email.
        </p>
        <p className="muted">
          The responsible entity, mailbox retention policy and privacy contact
          are pending approval for public launch.
        </p>
      </div>
    </section>
  );
}
