import type { WorkspaceCompanion } from "./companion-apps";
import { estatePath } from "@/features/real-estate/model";
import { mappingTools } from "./mapping-tools";

type WorkspaceGroup = {
  title: string;
  links: readonly { href: string; label: string }[];
  beta?: boolean;
};

export function workspaceGroups(
  companions: readonly Pick<WorkspaceCompanion, "href" | "label">[],
): readonly WorkspaceGroup[] {
  return [
    {
      title: "Geography",
      links: [
        { href: "/map", label: "Explore Map" },
        { href: "/maps/realworld-simulation", label: "Driving Simulation" },
        { href: "/maps/gaming-simulation", label: "World Simulation" },
        { href: estatePath, label: "Real Estate" },
      ],
    },
    { title: "Mapping", links: mappingTools, beta: true },
    ...(companions.length ? [{ title: "Analysis", links: companions }] : []),
  ];
}
