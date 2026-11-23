import NavigationApp from "./client";
import { pageMetadata } from "@/lib/site";
import "maplibre-gl/dist/maplibre-gl.css";
import "mapillary-js/dist/mapillary.css";
import "./map.css";
export const metadata = pageMetadata(
  "/map",
  "MAP · Ann Arbor navigation",
  "Explore Ann Arbor in 3D, plan a road route and play back the journey.",
);
export default function MapPage() {
  return <NavigationApp />;
}
