import Link from "next/link";
import { publishedProjects } from "@sherpai/content";
import { FeaturedProjects } from "@/components/project-plates";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/work",
  "Selected work",
  "Case studies and project notes from SHERP-AI, with methods, sources and limitations.",
);

export default function WorkPage() {
  return (
    <section className="page work-page wrap">
      <p className="eyebrow">Selected work</p>
      <h1>Maps, models and the evidence behind them.</h1>
      <p className="page-lede">
        Read what each project set out to do, what the team could review and
        where the evidence runs out.
      </p>
      <FeaturedProjects heading="h2" />
      <section className="work-references" aria-labelledby="references-title">
        <h2 id="references-title">More project notes</h2>
        {publishedProjects
          .filter((project) => !project.featured)
          .map((project) => (
            <article className="work-row" key={project.slug}>
              <p className="data-label">{project.status}</p>
              <h3>
                <Link href={`/work/${project.slug}`}>{project.title}</Link>
              </h3>
              <p>{project.summary}</p>
            </article>
          ))}
      </section>
    </section>
  );
}
