import type { WorkspaceCompanion } from "./companion-apps";
import { estatePath } from "@/features/real-estate/model";
import { mappingTools } from "./mapping-tools";

type WorkspaceGroup = {
  title: string;
  links: readonly { href: string; label: string }[];
};

export function workspaceGroups(
  companions: readonly Pick<WorkspaceCompanion, "href" | "label">[],
): readonly WorkspaceGroup[] {
  // The same directory is shown locally and on Vercel. The native game
  // launches only on the local Mac; the menu entry stays in both places.
  return [
    {
      title: "Geography",
      links: [
        { href: "/maps/realworld-simulation", label: "Driving Simulation" },
        { href: "/gaming-simulation", label: "Gaming Simulation" },
        { href: "/maps/gaming-simulation", label: "World Simulation" },
        { href: estatePath, label: "Real Estate" },
        { href: "/map", label: "Explore Map" },
      ],
    },
    { title: "Mapping", links: mappingTools },
    ...(companions.length ? [{ title: "Analysis", links: companions }] : []),
  ];
}
