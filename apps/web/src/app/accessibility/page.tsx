import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/accessibility",
  "Accessibility",
  "How to use the SherpAI website with a keyboard and report an access barrier.",
);

export default function AccessibilityPage() {
  return (
    <section className="page wrap">
      <h1>Accessibility</h1>
      <div className="legal-copy">
        <h2>Find a workspace</h2>
        <p>On the homepage and in the map header, use ⌘ K or Ctrl K to search
          by name or task. Use the arrow keys to choose a tool, Enter to open it
          and Escape to dismiss the workspace menu.</p>
        <h2>Review a footprint</h2>
        <p>
          The main navigation and preview controls work with a keyboard. Use the
          skip link to move to the page content. In the preview, the slider
          changes layer visibility, and the candidate selector and text provide
          a way to review outlines.
        </p>
        <p>
          The site adapts to text zoom and reduced-motion preferences. If you
          encounter a barrier, note the page name and the problem you ran into.
        </p>
      </div>
    </section>
  );
}
