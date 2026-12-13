import { ProjectGallery } from "@/components/project-plates";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/work",
  "Selected work",
  "Case studies and project notes from SherpAI, with methods, sources and limitations.",
);

export default function WorkPage() {
  return (
    <section className="page work-page wrap">
      <p className="eyebrow">Selected work</p>
      <h1>Geospatial case studies</h1>
      <p className="page-lede">
        Compare data sources, methods and limitations across projects.
      </p>
      <ProjectGallery heading="h2" />
    </section>
  );
}
