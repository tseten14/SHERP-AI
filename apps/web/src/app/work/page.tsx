import { ProjectGallery } from "@/components/site/project-plates";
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
      <h1>Maps, models and the evidence behind them.</h1>
      <p className="page-lede">
        Read what each project set out to do, what the team could review and
        where the evidence runs out.
      </p>
      <ProjectGallery heading="h2" />
    </section>
  );
}
