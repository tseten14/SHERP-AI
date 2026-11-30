import { useMemo, useState } from "react";
import type { SceneObject } from "./scene-object";

export function ObjectInspector({
  objects,
  selected,
  select,
}: {
  objects: SceneObject[];
  selected?: SceneObject;
  select: (item?: SceneObject) => void;
}) {
  const [term, setTerm] = useState("");
  const matches = useMemo(() => {
    const text = term.trim().toLowerCase();
    if (!text) return [];
    return objects
      .filter((item) =>
        (item.name + " " + item.category + " " + item.id)
          .toLowerCase()
          .includes(text),
      )
      .slice(0, 12);
  }, [objects, term]);
  return (
    <section className="rw-card rw-object" aria-label="Mapped object inspector">
      <h2>Object inspector</h2>
      <label className="rw-field">
        Find in scene
        <input
          type="search"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Name, class or source ID"
        />
      </label>
      {!!term.trim() && (
        <ul className="rw-results">
          {matches.map((item) => (
            <li key={item.id}>
              <button
                onClick={() => {
                  select(item);
                  setTerm("");
                }}
              >
                {item.name || item.category} <small>{item.category}</small>
              </button>
            </li>
          ))}
          {!matches.length && <li>No matching records.</li>}
        </ul>
      )}
      {selected ? (
        <>
          <div className="rw-selected-heading">
            <h3>{selected.name || selected.category}</h3>
            <button
              onClick={() => select()}
              aria-label="Clear object selection"
            >
              ×
            </button>
          </div>
          <dl className="rw-readouts">
            {Object.entries({
              Classification: selected.category,
              Geometry: selected.geometryType,
              Source: selected.source,
              "Source snapshot": selected.sourceDate ?? "Date unavailable",
              License: selected.license,
              Evidence: selected.status,
              Coordinates: selected.at
                .slice()
                .reverse()
                .map((v) => v.toFixed(5))
                .join(", "),
              Record: selected.id,
              ...selected.attributes,
            }).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p className="rw-hint">
          Select a mapped surface or search the{" "}
          {objects.length.toLocaleString()} local records.
        </p>
      )}
    </section>
  );
}
