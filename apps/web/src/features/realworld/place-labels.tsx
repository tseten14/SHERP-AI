import { memo } from "react";
import { symbols, type ScenePlace, type ScreenPlace } from "./places";

export const PlaceLabels = memo(function PlaceLabels({
  labels,
  onPick,
  mini = false,
}: {
  labels: ScreenPlace[];
  onPick: (item: ScenePlace) => void;
  mini?: boolean;
}) {
  return (
    <div
      className={mini ? "rw-place-labels rw-mini-labels" : "rw-place-labels"}
      aria-label={mini ? "Minimap places" : "Scene places"}
    >
      {labels.map(({ item, x, y }) =>
        item.kind === "street" ? (
          <span
            className="rw-street-label"
            key={item.id}
            style={{ left: x, top: y }}
          >
            {item.name}
          </span>
        ) : (
          <button
            type="button"
            className="rw-place-label"
            data-kind={item.kind}
            key={item.id}
            style={{ left: x, top: y }}
            onClick={() => onPick(item)}
            title={item.name}
            aria-label={item.name}
          >
            <i aria-hidden="true">{symbols[item.kind]}</i>
            <span>{item.name}</span>
          </button>
        ),
      )}
    </div>
  );
});
