import "maplibre-gl/dist/maplibre-gl.css";
import "../../mapping.css";
import GeoDataWorkspace from "@/features/mapping/geodata-workspace";
import { mappingStartupError } from "@/lib/mapping-gateway";
import { mappingOperatorSession } from "@/lib/mapping-session";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/tools/geodata-engine",
  "Data Ingestion Pipeline",
  "Check CSV and GeoJSON files for invalid locations and duplicate IDs, then publish a map or save survey observations.",
  { noIndex: true },
);

export default async function GeoDataPage() {
  return (
    <GeoDataWorkspace
      operator={await mappingOperatorSession()}
      initialError={mappingStartupError("geodata")}
    />
  );
}
