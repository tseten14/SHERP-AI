import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublishedProject, publishedProjects } from "@sherpai/content";
import { ProjectPlate } from "@/components/project-plates";
import { FootprintMap } from "@/components/footprint-map";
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
            ["Geography and scope", study.scope],
            ["The problem", study.problem],
            ["Method and contribution", study.method],
            ["Review process", study.review],
            ["Output", study.output],
            ["Limits", study.limits],
          ].map(([heading, copy]) => (
            <section key={heading}>
              <h2>{heading}</h2>
              <p>{copy}</p>
            </section>
          ))}
        </div>
        <aside className="source-panel">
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
          <Link className="text-link" href="/contact">
            Discuss a related pilot
          </Link>
        </aside>
      </div>
    </article>
  );
}
