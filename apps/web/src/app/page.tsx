import Link from "next/link";
import { StudioIcon } from "@/components/studio-icon";
import { InventoryPreview } from "@/components/inventory-preview";
import { WorkspaceIndex } from "@/components/workspace-index";
import { ProjectGallery } from "@/components/project-plates";
import { analysisToolsEnabled, companions } from "@/lib/companion-apps";
import { workspaceGroups } from "@/lib/workspace-directory";

export default function Home() {
  return (
    <>
      <section className="survey-index wrap" aria-labelledby="index-title">
        <div className="survey-intro">
          <p className="eyebrow">Geospatial engineering studio</p>
          <h1 id="index-title">The spatial workbench.</h1>
          <p>
            {analysisToolsEnabled
              ? "Explore street-level inventories, review satellite detections and simulate journeys through mapped environments."
              : "Explore street-level inventories and simulate journeys through mapped environments."}
          </p>
          <a className="button primary" href="/map">
            Open Explore Map <StudioIcon name="arrow" />
          </a>
        </div>
        <InventoryPreview />
      </section>
      <section className="workspace-directory wrap" aria-labelledby="workspace-heading">
        <h2 id="workspace-heading">Workspaces</h2>
        <WorkspaceIndex groups={workspaceGroups(companions)} />
      </section>
      <section className="wrap section" aria-labelledby="work-title">
        <div className="section-head">
          <h2 id="work-title">Selected work</h2>
          <Link prefetch={false} className="text-link" href="/work">
            All projects
          </Link>
        </div>
        <ProjectGallery includeMapFeature />
      </section>
    </>
  );
}
