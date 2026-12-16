import { GuideContents } from "../guide-contents";
import Link from "next/link";
import { notFound } from "next/navigation";
import { renderDoc } from "@/lib/render-doc";
import { readRepoDoc } from "@/lib/read-repo-doc";
import { pageMetadata } from "@/lib/site";
import { guides } from "@/lib/site-guides.mjs";
import "../settings.css";

// Only registered slugs become pages. A request path never becomes a filename.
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
  const { blocks, sections } = renderDoc(readRepoDoc(file));
  return (
    <section className="page wrap settings-page">
      <nav className="settings-guide-nav" aria-label="Documentation">
        <Link className="text-link" href="/settings">
          Settings
        </Link>
        {Object.entries(guides).map(([slug, { title }]) => (
          <Link
            key={slug}
            className="text-link"
            href={`/settings/${slug}`}
            aria-current={guide === slug ? "page" : undefined}
          >
            {title}
          </Link>
        ))}
      </nav>
      <div className="settings-guide-layout">
        <GuideContents key={guide} sections={sections} />
        <article className="settings-prose settings-guide-body">
          {blocks}
        </article>
      </div>
    </section>
  );
}
