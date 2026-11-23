import { useMemo, useState } from "react";
import { sample, type Journey, type Coord } from "./routes";
export function RouteInset({
  route,
  progress,
}: {
  route: Journey;
  progress: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const { project, path } = useMemo(() => {
    const [x, y] = route.points[0],
      scale = 111320 * Math.cos((y * Math.PI) / 180);
    const project = ([lon, lat]: Coord) => [
      (lon - x) * scale,
      (y - lat) * 111320,
    ];
    return {
      project,
      path: route.points
        .map(
          (p, i) =>
            (i ? "L" : "M") +
            project(p)
              .map((n) => n.toFixed(1))
              .join(" "),
        )
        .join(" "),
    };
  }, [route]);
  const pos = sample(route, progress),
    [x, y] = project(pos.at),
    span = expanded ? 350 : 120;
  return (
    <button
      className="route-inset"
      aria-label={expanded ? "Reduce route minimap" : "Expand route minimap"}
      aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}
    >
      <svg
        viewBox={[x - span, y - span, 2 * span, 2 * span].join(" ")}
        aria-label="North-up local route"
      >
        <path d={path} stroke="#256d86" strokeWidth={span / 22} fill="none" />
        <path
          transform={`translate(${x} ${y}) rotate(${pos.bearing}) scale(${span / 90})`}
          d="M0 -12 L7 8 L0 5 L-7 8Z"
          fill="#fcad47"
          stroke="#253c38"
          strokeWidth="1.5"
        />
      </svg>
      <span>N ↑ · Route</span>
    </button>
  );
}
