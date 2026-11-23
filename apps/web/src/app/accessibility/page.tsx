import Link from "next/link";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/accessibility",
  "Accessibility",
  "How to use the SHERP-AI website with a keyboard and report an access barrier.",
);

export default function AccessibilityPage() {
  return (
    <section className="page wrap">
      <h1>Accessibility</h1>
      <div className="legal-copy">
        <p>
          The main navigation and preview controls work with a keyboard. Use the
          skip link to move to the page content. In the preview, the slider
          changes layer visibility, and the candidate selector and text provide
          a way to review outlines.
        </p>
        <p>
          The site adapts to text zoom and reduced-motion preferences. If you
          encounter a barrier, use the <Link href="/contact">contact page</Link>{" "}
          and include the page name and the problem you ran into.
        </p>
      </div>
    </section>
  );
}
