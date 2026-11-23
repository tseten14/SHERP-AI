import { actors, type Layers } from "./actors";
import { sample, type Journey } from "./routes";
export function PerceptionPanel({
  route,
  progress,
  layers,
  change,
}: {
  route: Journey;
  progress: number;
  layers: Layers;
  change: (next: Layers) => void;
}) {
  const scene = actors(route, progress),
    ego = sample(route, progress);
  const nearest = scene.reduce(
    (min, item) => Math.min(min, item.range),
    Infinity,
  );
  return (
    <section className="perception-card" aria-label="Synthetic perception">
      <div className="sensor-summary">
        <svg
          viewBox="-36 -36 72 72"
          role="img"
          aria-label="Bird’s-eye synthetic scene, vehicle facing up"
        >
          {layers.coverage && (
            <circle r="32" fill="none" stroke="#769c92" strokeDasharray="1 3" />
          )}
          <path d="M0 -4 L2 3 L-2 3Z" fill="#ffe49b" />
          {layers.objects &&
            scene.map((item, i) => (
              <circle
                key={i}
                cx={item.x}
                cy={-item.y}
                r={item.name === "Lead vehicle" ? 2.3 : 1.7}
                fill={
                  item.name === "Pedestrian"
                    ? "#efa7d2"
                    : item.name === "Road cone"
                      ? "#ffbb83"
                      : "#88e4cf"
                }
              />
            ))}
        </svg>
        <div>
          <b>{scene.length} simulated objects</b>
          <small>
            Closest {Number.isFinite(nearest) ? nearest.toFixed(1) + " m" : "—"}{" "}
            · 32 m range
          </small>
          <small>
            Ego {Math.round((route.offsets.at(-1)! / route.seconds) * 3.6)} km/h
            modeled
          </small>
        </div>
      </div>
      <details>
        <summary>Developer details</summary>
        {Object.entries(layers).map(([k, v]) => (
          <label className="inline-control" key={k}>
            <input
              type="checkbox"
              checked={v}
              onChange={(e) => change({ ...layers, [k]: e.target.checked })}
            />
            {k === "points"
              ? "Synthetic returns"
              : k === "objects"
                ? "Object models"
                : k==="boxes"?"Bounding indicators":k==="labels"?"Distance and bearing labels":"Sensor coverage"}
          </label>
        ))}
        <small>
          Ego {ego.at[1].toFixed(5)}, {ego.at[0].toFixed(5)} ·{" "}
          {Math.round((ego.bearing + 360) % 360)}°
        </small>
        {scene.map((s, i) => (
          <p key={i}>
            {s.name} · {s.range.toFixed(1)} m · {s.bearing.toFixed(0)}° relative
            to north · {s.speed.toFixed(1)} m/s · {s.at[1].toFixed(5)},{" "}
            {s.at[0].toFixed(5)}
          </p>
        ))}
      </details>
    </section>
  );
}
