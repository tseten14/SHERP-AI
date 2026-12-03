import Link from "next/link";
import { notFound } from "next/navigation";
import { docSections, renderDoc } from "@/lib/render-doc";
import { readRepoDoc } from "@/lib/read-repo-doc";
import { pageMetadata } from "@/lib/site";
import "../settings.css";

const guides = {
  "user-guide": {
    file: "USER_GUIDE.md",
    title: "User guide",
    description:
      "Find your way around SherpAI and understand its maps, simulations, and analysis tools.",
  },
  "developer-guide": {
    file: "SYSTEM_DESIGN.md",
    title: "Developer guide",
    description:
      "Local setup, system design, data sources, and deployment for the SherpAI monorepo.",
  },
};

export const dynamicParams = false;
export function generateStaticParams() {
  return Object.keys(guides).map((guide) => ({ guide }));
}

type Props = { params: Promise<{ guide: string }> };

function guideFor(name: string) {
  if (!Object.hasOwn(guides, name)) notFound();
  return guides[name as keyof typeof guides];
}

export async function generateMetadata({ params }: Props) {
  const { guide } = await params;
  const { title, description } = guideFor(guide);
  return pageMetadata("/settings/" + guide, title, description, {
    noIndex: true,
  });
}

export default async function GuidePage({ params }: Props) {
  const { guide } = await params;
  const { file } = guideFor(guide);
  const markdown = readRepoDoc(file);
  return (
    <section className="page wrap settings-page">
      <nav className="settings-guide-nav" aria-label="Documentation">
        <Link className="text-link" href="/settings">
          Settings
        </Link>
        <Link
          className="text-link"
          href="/settings/user-guide"
          aria-current={guide === "user-guide" ? "page" : undefined}
        >
          User guide
        </Link>
        <Link
          className="text-link"
          href="/settings/developer-guide"
          aria-current={guide === "developer-guide" ? "page" : undefined}
        >
          Developer guide
        </Link>
      </nav>
      <div className="settings-guide-layout">
        <nav
          className="settings-card settings-contents"
          aria-labelledby="guide-contents"
        >
          <h2 id="guide-contents">On this page</h2>
          <ul>
            {docSections(markdown).map(({ id, label }) => (
              <li key={id}>
                <a href={"#" + id}>{label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <article className="settings-prose settings-guide-body">
          {renderDoc(markdown)}
        </article>
      </div>
    </section>
  );
}
