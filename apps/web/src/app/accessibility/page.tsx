import Link from "next/link";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/accessibility",
  "Accessibility",
  "Keyboard navigation, guide search, film captions and footprint review in SherpAI.",
);

export default function AccessibilityPage() {
  return (
    <section className="page wrap">
      <h1>Accessibility</h1>
      <div className="legal-copy">
        <h2>Find a workspace</h2>
        <p>
          On Home or in a map workspace, press ⌘ K or Ctrl K to search by name
          or task. Use the up and down arrows to choose a tool and Enter to open
          it. On Home, Escape clears the search. In a workspace, Escape closes
          the menu and returns focus to Workspaces.
        </p>
        <h2>Search the guides</h2>
        <p>
          Open the{" "}
          <Link className="text-link" href="/settings/user-guide">
            user guide
          </Link>{" "}
          or{" "}
          <Link className="text-link" href="/settings/developer-guide">
            developer guide
          </Link>
          . Type a button name, phrase or command in the search field. Tab to
          a result and press Enter to jump to its heading. Tab to a long code
          sample and use the arrow keys to scroll it.
        </p>
        <h2>Watch with captions</h2>
        <p>
          Choose Watch the film on Home or the sign-in page. Use the video
          player’s captions menu to select English. Escape closes the player
          after you leave fullscreen.
        </p>
        <h2>Review a footprint</h2>
        <p>
          Use the skip link to move to the page content. In the footprint
          preview, use the slider to change layer visibility. The candidate
          selector and text describe each outline for review.
        </p>
        <h2>Reading and motion</h2>
        <p>
          Use browser zoom to enlarge text. The site responds to reduced-motion
          preferences. If you encounter a barrier, note the page, the control
          and the step that was difficult to complete.
        </p>
      </div>
    </section>
  );
}
