import Link from "next/link";
import { notFound } from "next/navigation";
import { publishedProjects, type BuyerType } from "@sherpai/content";
import { pageMetadata } from "@/lib/site";

const audiences: Record<
  string,
  {
    title: string;
    intro: string;
    input: string;
    output: string;
    buyer: BuyerType;
  }
> = {
  development: {
    title: "For development organizations",
    intro:
      "Give program staff and local reviewers a shared way to check the data behind a decision.",
    input:
      "Bring a study area, the current evidence and a local review contact. Outline any restrictions on community data.",
    output:
      "A reviewed layer or source-linked view with coverage notes and a handoff your team can repeat.",
    buyer: "public-development",
  },
  mapping: {
    title: "For mapping and GIS teams",
    intro:
      "Inspect candidate data alongside your reference layers and keep the decision history with the export.",
    input:
      "Bring the reference layer, permitted imagery, target GIS format and the rules your team uses to accept an edit.",
    output:
      "A sample review workflow, a versioned layer and a record of acceptance, rejection and pending work.",
    buyer: "private-geospatial",
  },
  government: {
    title: "For government and energy agencies",
    intro:
      "Make source limits and assumptions visible in a energy or infrastructure analysis.",
    input:
      "Bring a policy or planning question, the reporting geography and approved sources.",
    output:
      "A source-linked view and method notes that distinguish estimates, reported records and planning scenarios.",
    buyer: "government-energy",
  },
};

type Props = { params: Promise<{ slug: string }> };
export const dynamicParams = false;
export function generateStaticParams() {
  return Object.keys(audiences).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const item = audiences[slug];
  if (!item) notFound();
  return pageMetadata(`/audiences/${slug}`, item.title, item.intro);
}

export default async function AudiencePage({ params }: Props) {
  const item = audiences[(await params).slug];
  if (!item) notFound();
  return (
    <section className="page wrap">
      <h1>{item.title}</h1>
      <p className="page-lede">{item.intro}</p>
      <div className="two-column">
        <div className="method-list">
          <section>
            <h2>What we need</h2>
            <p>{item.input}</p>
          </section>
          <section>
            <h2>What you get</h2>
            <p>{item.output}</p>
          </section>
          <Link className="button primary" href="/contact">
            Discuss a pilot
          </Link>
        </div>
        <aside className="source-panel">
          <h2>Related work</h2>
          <ul>
            {publishedProjects
              .filter(
                (project) =>
                  project.featured && project.buyers.includes(item.buyer),
              )
              .map((project) => (
                <li key={project.slug}>
                  <Link href={`/work/${project.slug}`}>{project.title}</Link>
                </li>
              ))}
          </ul>
        </aside>
      </div>
    </section>
  );
}
