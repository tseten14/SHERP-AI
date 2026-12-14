import { MapIcon } from "./explore-icons";
import { useState } from "react";
import type { Map as CityMap } from "maplibre-gl";
import {
  useWorkspaceGeography,
  type GeographicView,
} from "../workspace/context";

function coordinates(view: GeographicView) {
  return view.center[1].toFixed(5) + "°, " + view.center[0].toFixed(5) + "°";
}

/** Keep location private to the live map, including when other panes are open. */
export function ViewBookmark({
  map,
  onPitch,
}: {
  map?: CityMap | null;
  onPitch: (three: boolean) => void;
}) {
  const view = useWorkspaceGeography();
  const [saved, setSaved] = useState<GeographicView | null>(null);
  return (
    <div className="view-bookmark">
      <span className="view-coordinate">
        {view ? coordinates(view) : "Locating map…"}
      </span>
      <button
        type="button"
        disabled={!view}
        onClick={() => setSaved(view)}
        title="Keep this camera position while the map is open"
      >
        <MapIcon name="save" />
        {saved ? "Replace view" : "Save view"}
      </button>
      {saved && (
        <button
          type="button"
          disabled={!map}
          title={"Return to " + coordinates(saved)}
          onClick={() => {
            onPitch(saved.pitch > 0);
            map?.easeTo({ ...saved, duration: 450 });
          }}
        >
          Restore
        </button>
      )}
    </div>
  );
}
