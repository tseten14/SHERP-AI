import { memo } from "react";
import { symbols, type ScenePlace, type ScreenPlace } from "./places";

export const PlaceLabels = memo(function PlaceLabels({
  labels,
  onPick,
  mini = false,
  onElement,
}: {
  labels: ScreenPlace[];
  onPick: (item: ScenePlace) => void;
  mini?: boolean;
  onElement?: (id: string, element: HTMLElement | null) => void;
}) {
  return (
    <div
      className={mini ? "rw-place-labels rw-mini-labels" : "rw-place-labels"}
      role="group"
      aria-label={mini ? "Minimap places" : "Scene places"}
    >
      {labels.map(({ item, x, y }) =>
        item.kind === "street" ? (
          <span
            className="rw-street-label"
            key={item.id}
            ref={
              onElement
                ? (el) => {
                    onElement(item.id, el);
                  }
                : undefined
            }
            style={
              onElement
                ? {
                    left: 0,
                    top: 0,
                    transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`,
                  }
                : { left: x, top: y }
            }
          >
            {item.name}
          </span>
        ) : (
          <button
            type="button"
            className="rw-place-label"
            data-kind={item.kind}
            key={item.id}
            ref={
              onElement
                ? (el) => {
                    onElement(item.id, el);
                  }
                : undefined
            }
            style={
              onElement
                ? {
                    left: 0,
                    top: 0,
                    transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`,
                  }
                : { left: x, top: y }
            }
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
