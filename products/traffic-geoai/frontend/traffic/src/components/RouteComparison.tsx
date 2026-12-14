import type { RouteData } from "@/lib/api/traffic";
import "./RouteComparison.css";

interface RouteComparisonProps {
  routes: RouteData[];
  selectedIndex: number;
  onSelect: (index: number) => void;
}

function valid(value: number) {
  return Number.isFinite(value) && value >= 0;
}

function duration(seconds: number) {
  if (!valid(seconds)) return "Time unavailable";
  if (seconds > 0 && seconds < 1) return "<1 sec";
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const remainder = total % 60;
  return minutes ? `${minutes} min${remainder ? ` ${remainder} sec` : ""}` : `${total} sec`;
}

function distance(meters: number) {
  if (!valid(meters)) return "Distance unavailable";
  const miles = meters / 1609.344;
  return miles > 0 && miles < 0.1 ? "<0.1 mi" : `${miles.toFixed(1)} mi`;
}

export function RouteComparison({ routes, selectedIndex, onSelect }: RouteComparisonProps) {
  if (!routes.length) return null;

  // Incomplete estimates cannot establish a winner for that metric.
  const city = routes[0].engine === "Valhalla";
  const compare = routes.length > 1;
  const fastest =
    compare && routes.every((r) => valid(r.durationSeconds))
      ? Math.min(...routes.map((r) => r.durationSeconds))
      : null;
  const shortest =
    compare && routes.every((r) => valid(r.distanceMeters))
      ? Math.min(...routes.map((r) => r.distanceMeters))
      : null;
  const leaders = routes.filter((r) => r.durationSeconds === fastest);
  const tiedDistance = routes.filter((r) => r.distanceMeters === shortest).length > 1;

  return (
    <section className="route-comparison" aria-label="Driving route estimates">
      <div className="route-comparison__options">
        {routes.map(({ durationSeconds, distanceMeters }, index) => {
          const details: string[] = [];
          if (fastest !== null) {
            if (durationSeconds === fastest) {
              details.push(leaders.length > 1 ? "Tied fastest" : "Fastest");
            } else {
              details.push(`+${duration(durationSeconds - fastest)}`);
              // Multiple fastest routes may have different lengths.
              if (leaders.length === 1 && valid(distanceMeters) && valid(leaders[0].distanceMeters)) {
                const delta = distanceMeters - leaders[0].distanceMeters;
                if (delta) details.push(`${distance(Math.abs(delta))} ${delta < 0 ? "shorter" : "longer"}`);
              }
            }
          }
          if (shortest !== null && distanceMeters === shortest) {
            details.push(tiedDistance ? "Tied shortest" : "Shortest");
          }

          if (city) {
            const signals = routes[index].nearbySignals;
            details.push(
              signals
                ? signals.length + (signals.length === 1 ? " signal nearby" : " signals nearby")
                : "Signal coverage unavailable",
            );
          }
          return (
            <button
              key={index}
              type="button"
              className="route-comparison__option"
              aria-pressed={selectedIndex === index}
              onClick={() => onSelect(index)}
            >
              <span>{index === 0 ? "Primary" : `Alternative ${index}`}</span>
              <strong>
                {duration(durationSeconds)} · {distance(distanceMeters)}
              </strong>
              {details.length > 0 && <span>{details.join(" · ")}</span>}
            </button>
          );
        })}
      </div>
      <p>
        {city ? "Valhalla" : "OSRM"} estimates exclude live traffic.
        {fastest !== null && leaders.length < routes.length && " Changes vs. fastest."}
        {city && routes[0].nearbySignals && (
          <span>
            {" "}
            Each route counts mapped signals within 25 m of its path, including nearby streets. These are not
            predicted stops. OpenStreetMap {routes[0].citySnapshot}.
          </span>
        )}
        {compare && !city && " Selection changes map focus only. Infrastructure refers to the primary route."}
      </p>
    </section>
  );
}
