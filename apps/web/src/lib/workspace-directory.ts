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
  // next.config.ts sets shortcut visibility at build time. The proxy checks
  // the host on every request, including direct links to the launcher.
  const localGame = process.env.NEXT_PUBLIC_SHERPAI_LOCAL_GAME === "1";
  const explore = { href: "/map", label: "Explore Map" };
  return [
    {
      title: "Geography",
      links: [
        ...(localGame ? [] : [explore]),
        { href: "/maps/realworld-simulation", label: "Driving Simulation" },
        ...(localGame
          ? [{ href: "/gaming-simulation", label: "Gaming Simulation" }]
          : []),
        { href: "/maps/gaming-simulation", label: "World Simulation" },
        { href: estatePath, label: "Real Estate" },
        ...(localGame ? [explore] : []),
      ],
    },
    { title: "Mapping", links: mappingTools },
    ...(companions.length ? [{ title: "Analysis", links: companions }] : []),
  ];
}
