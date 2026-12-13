import Link from "next/link";
import { InventoryPreview } from "@/components/inventory-preview";
import { WorkspaceIndex } from "@/components/workspace-index";
import { ProjectGallery } from "@/components/project-plates";
import { companions } from "@/lib/companion-apps";
import { workspaceGroups } from "@/lib/workspace-directory";

export default function Home() {
  return (
    <>
      <div className="studio-index wrap">
        <div className="studio-heading">
          <h1>The spatial workbench.</h1>
          <p>Inspect mapped streets, compare datasets and test routes in 3D.</p>
        </div>
        <section className="workspace-directory" aria-labelledby="workspace-heading">
          <h2 id="workspace-heading">Workspaces</h2>
          <WorkspaceIndex groups={workspaceGroups(companions)} />
        </section>
        <InventoryPreview />
      </div>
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
