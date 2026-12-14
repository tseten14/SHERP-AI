import { companions } from "@/lib/companion-apps";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublishedProject, publishedProjects } from "@sherpai/content";
import { ProjectPlate } from "@/components/site/project-plates";
import { FootprintMap } from "@/components/site/footprint-map";
import { caseStudies } from "@/lib/case-studies";
import { pageMetadata } from "@/lib/site";

type Props = { params: Promise<{ slug: string }> };
export const dynamicParams = false;

export function generateStaticParams() {
  return publishedProjects.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props) {
  const project = getPublishedProject((await params).slug);
  if (!project) notFound();
  return pageMetadata(`/work/${project.slug}`, project.title, project.summary, {
    image: `/work/${project.slug}/opengraph-image`,
  });
}

export default async function CasePage({ params }: Props) {
  const project = getPublishedProject((await params).slug);
  if (!project) notFound();
  const study = caseStudies[project.slug];
  const tools: Record<string, string> = {
    "ann-arbor-footprints": "a2-footprints",
    "traffic-routing": "traffic-geoai",
  };
  const workspace = companions.find(app => app.id === (tools[project.slug] ?? project.slug));
  return (
    <article className="case-page wrap">
      <Link className="text-link" href="/work">
        All work
      </Link>
      <p className="eyebrow">
        {project.status} · {project.category}
      </p>
      <h1>{project.title}</h1>
      <p className="page-lede">{project.summary}</p>
      <nav aria-label="Case study" className="case-jumps">
        <a href="#scope">Scope</a>
        <a href="#review">Review</a>
        <a href="#limits">Limits</a>
        <a href="#sources">Sources</a>
        {workspace && <a href={workspace.href}>Open {workspace.label} ↗</a>}
      </nav>
      {project.slug === "molokai-footprints" && (
        <div className="two-column case-visual">
          <FootprintMap />
          <div>
            <h2>From candidate to review decision</h2>
            <p>
              Try the comparison and decision steps with the studio’s synthetic
              sample.
            </p>
            <Link className="button primary" href="/platform">
              Open the review preview
            </Link>
          </div>
        </div>
      )}
      {project.featured && project.slug !== "molokai-footprints" && (
        <div className="case-plate">
          <ProjectPlate slug={project.slug} />
          <p>
            {project.slug === "thermalpredict-ai"
              ? "The diagram shows the prediction step. Evaluating the output requires a separate, measured thermal reference."
              : "A policy target and an emissions estimate belong in separate records. Review their scope and units before comparing them."}
          </p>
        </div>
      )}
      <div className="case-content">
        <div className="case-copy">
          {[
            ["scope", "Geography and scope", study.scope],
            ["problem", "The problem", study.problem],
            ["method", "Method and contribution", study.method],
            ["review", "Review process", study.review],
            ["output", "Output", study.output],
            ["limits", "Limits", study.limits],
          ].map(([id, heading, copy]) => (
            <section key={id} id={id}>
              <h2>{heading}</h2>
              <p>{copy}</p>
            </section>
          ))}
        </div>
        <aside className="source-panel" id="sources">
          <h2>Sources and data</h2>
          <ul>
            {study.sources.map((source) => (
              <li key={source.label}>
                <strong>
                  {source.href ? (
                    <a href={source.href}>{source.label}</a>
                  ) : (
                    source.label
                  )}
                </strong>
                <p>{source.description}</p>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </article>
  );
}
