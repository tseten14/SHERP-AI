import "maplibre-gl/dist/maplibre-gl.css";
import "../../mapping.css";
import MapDiffWorkspace from "@/features/mapping/mapdiff-workspace";
import { mappingOperatorSession } from "@/lib/mapping-session";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/tools/mapdiff-ai",
  "MapDiff AI",
  "Test a trained model, explore fine-tuning results and review changes between map and survey vectors.",
  { noIndex: true },
);

export default async function MapDiffPage() {
  return <MapDiffWorkspace operator={await mappingOperatorSession()} />;
}
