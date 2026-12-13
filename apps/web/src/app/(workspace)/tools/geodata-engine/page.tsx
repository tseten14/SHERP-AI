import "maplibre-gl/dist/maplibre-gl.css";
import "../../mapping.css";
import GeoDataWorkspace from "@/features/mapping/geodata-workspace";
import { mappingOperatorSession } from "@/lib/mapping-session";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/tools/geodata-engine",
  "GeoData Engine",
  "Ingest, validate and version geospatial datasets.",
  { noIndex: true },
);

export default async function GeoDataPage() {
  return <GeoDataWorkspace operator={await mappingOperatorSession()} />;
}
