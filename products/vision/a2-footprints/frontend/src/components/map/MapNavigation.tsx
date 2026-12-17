/** In plain language: Moves the map for explicit navigation commands while keeping routine selection updates from moving the camera. */
import { useEffect, useRef } from "react";
import { useMap } from "react-leaflet";
import { listenForWorkspaceCenter } from "../../../../../../../packages/map/src/workspace-center";

/** Selection/highlight changes are not navigation commands. Only a new version
 * (Next, review-list navigation, or an explicit agent jump) moves the camera.
 * This also keeps background queue refreshes from unexpectedly moving the map.
 */
export function FlyTo({ target, version }: { target: [number, number] | null; version: number }) {
  const map = useMap();
  const lastVersion = useRef(version);
  useEffect(() => {
    if (lastVersion.current === version) return;
    lastVersion.current = version;
    if (target) map.flyTo(target, Math.max(map.getZoom(), 18), { duration: 0.5 });
  }, [map, target, version]);
  return null;
}

/** Grid clicks update the outline; only explicit grid navigation fits the view. */
export function FitBounds({ target, version }: {
  target: [[number, number], [number, number]] | null;
  version: number;
}) {
  const map = useMap();
  const lastVersion = useRef(version);
  useEffect(() => {
    if (lastVersion.current === version) return;
    lastVersion.current = version;
    if (target) map.flyToBounds(target, { padding: [40, 40], maxZoom: 17, duration: 0.55 });
  }, [map, target, version]);
  return null;
}


/** Panning is independent of the review queue, scan center and edit selection. */
export function WorkspaceLocation() {
  const map = useMap();
  useEffect(() => listenForWorkspaceCenter((lat, lon) => {
    map.setView([lat, lon], map.getZoom(), { animate: false });
  }, import.meta.env.VITE_SHERPAI_PARENT_ORIGIN), [map]);
  return null;
}
