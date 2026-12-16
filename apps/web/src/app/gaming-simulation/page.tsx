import { WorkspaceSwitcher } from "@/components/workspace/workspace-switcher";
import { companions } from "@/lib/companion-apps";
import { cityCapturesAvailable } from "./captures";
import { headers } from "next/headers";
import { pageMetadata } from "@/lib/site";
import { GameShowcase } from "./showcase";

export const metadata = pageMetadata(
  "/gaming-simulation",
  "Gaming Simulation",
  "Explore Ann Arbor in SherpAI’s offline native game for Apple Silicon.",
);

export default async function GamingSimulationPage() {
  const request = await headers();
  const host = request.get("host") ?? "";
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(
    request.get("user-agent") ?? "",
  );
  const navigation = (
    <WorkspaceSwitcher
      active="/gaming-simulation"
      companions={companions.map(({ id, label, href }) => ({
        id,
        label,
        href,
        geolocation: false,
      }))}
    />
  );
  return (
    <GameShowcase
      navigation={navigation}
      cityCaptures={cityCapturesAvailable()}
      local={!mobile && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)}
      mounted={process.env.SHERPAI_NATIVE_GAME_LAUNCHER === "mounted"}
    />
  );
}
