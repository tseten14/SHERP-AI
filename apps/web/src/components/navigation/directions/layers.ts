import type { FeatureCollection } from "geojson";
import {
  Marker,
  type GeoJSONSource,
  type Map as CityMap,
  type PointLike,
} from "maplibre-gl";
import { sample, type Coord, type Journey, type Place } from "../routes";
import { durationText, distanceText } from "./requests";

const source = "directions";
const blue = "#1675ee";
const strokes = [
  ["directions-alternate-halo", false, "#ffffff", 9],
  ["directions-alternate", false, "#92bce9", 6],
  ["directions-halo", true, "#ffffff", 12],
  ["directions-edge", true, "#0955b8", 9],
  ["directions-route", true, blue, 6.5],
] as const;
const dots = "directions-points";

// Place each time on a distinct part of its route. Sample a fixed number of
// positions regardless of road length, and only reassess after camera moves.
export function labelRoutes(
  map: CityMap,
  routes: Journey[],
  selected: number,
  choose: (i: number) => void,
) {
  const labels = routes.map((route, index) => {
    const button = document.createElement("button");
    button.className = "direction-time";
    button.type = "button";
    button.textContent = durationText(route.seconds);
    button.setAttribute(
      "aria-label",
      `Route ${index + 1}, ${button.textContent}, ${distanceText(route)}`,
    );
    button.setAttribute("aria-pressed", String(index === selected));
    button.onclick = (event) => {
      event.stopPropagation();
      choose(index);
    };
    const positions = Array.from(
      { length: 21 },
      (_, i) => sample(route, i / 20).at,
    );
    const marker = new Marker({
      element: button,
      anchor: "bottom",
      offset: [0, -9],
    })
      .setLngLat(positions[10])
      .addTo(map);
    return { marker, button, positions };
  });

  function layout() {
    const { clientWidth, clientHeight } = map.getContainer();
    const paths = labels.map(({ positions }) =>
      positions.map((at) => map.project(at)),
    );
    const occupied: { x: number; y: number }[] = [];
    for (const i of new Set([selected, ...labels.keys()])) {
      const { marker, button, positions } = labels[i];
      const others = paths.flatMap((path, j) =>
        j === i ? [path[0], path[20]] : path,
      );
      let best = -1,
        score = -Infinity;
      for (let j = 3; j <= 17; j++) {
        const p = paths[i][j];
        if (
          p.x < 42 ||
          p.x > clientWidth - 42 ||
          p.y < 52 ||
          p.y > clientHeight ||
          occupied.some(
            (q) => Math.abs(p.x - q.x) < 84 && Math.abs(p.y - q.y) < 46,
          )
        )
          continue;
        const separation = Math.min(100, ...others.map((q) => p.dist(q)));
        const value = separation - 3 * Math.abs(j - 10);
        if (value > score) {
          score = value;
          best = j;
        }
      }
      button.hidden = best < 0;
      if (best >= 0) {
        marker.setLngLat(positions[best]);
        occupied.push(paths[i][best]);
      }
    }
  }
  layout();
  map.on("moveend", layout);
  return () => {
    map.off("moveend", layout);
    for (const { marker } of labels) marker.remove();
  };
}

export function renderDirections(
  map: CityMap,
  from: Place | null,
  to: Place | null,
  routes: Journey[],
  selected: number,
  walking: boolean,
): void {
  if (!map.getLayer("paper")) return;
  const existing = map.getSource<GeoJSONSource>(source);
  if (!from && !to) {
    if (!existing) return;
    if (map.getLayer(dots)) map.removeLayer(dots);
    for (const [id] of strokes) if (map.getLayer(id)) map.removeLayer(id);
    map.removeSource(source);
    return;
  }

  const data: FeatureCollection = { type: "FeatureCollection", features: [] };
  const active = routes[selected] ? selected : 0;
  if (from && to)
    routes.forEach(({ points }, route) => {
      if (points.length < 2) return;
      data.features.push({
        type: "Feature",
        properties: { route, selected: route === active },
        geometry: { type: "LineString", coordinates: points },
      });
    });
  for (const [place, color] of [
    [from, blue],
    [to, "#f45152"],
  ] as const) {
    if (place)
      data.features.push({
        type: "Feature",
        properties: { color },
        geometry: { type: "Point", coordinates: place.at },
      });
  }
  if (existing) existing.setData(data);
  else map.addSource(source, { type: "geojson", data });

  for (const [id, highlighted, color, width] of strokes) {
    // Dash lengths are in stroke widths. Keep the centers of all three
    // concentric walking dots aligned at the same screen-space interval.
    const dash = walking ? [0.1 / width, 14 / width] : undefined;
    if (map.getLayer(id)) {
      const dashed = Boolean(
        (map.getPaintProperty(id, "line-dasharray") as number[] | undefined)
          ?.length,
      );
      if (dashed !== walking)
        // null removes the dash so car, truck and cycle lines are solid again.
        map.setPaintProperty(id, "line-dasharray", (walking ? dash : null) as typeof dash);
      continue;
    }
    map.addLayer({
      id,
      source,
      type: "line",
      filter: ["==", ["get", "selected"], highlighted],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": color,
        "line-width": width,
        ...(dash && { "line-dasharray": dash }),
      },
    });
  }
  if (!map.getLayer(dots))
    map.addLayer({
      id: dots,
      source,
      type: "circle",
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-color": ["get", "color"],
        "circle-radius": 7,
        "circle-stroke-width": 3,
        "circle-stroke-color": "#ffffff",
        "circle-pitch-alignment": "viewport",
        "circle-pitch-scale": "viewport",
      },
    });
}

export function directionAt(map: CityMap, point: PointLike): number | null {
  const layers = ["directions-route", "directions-alternate"].filter((id) =>
    map.getLayer(id),
  );
  if (!layers.length) return null;
  const [x, y] = Array.isArray(point) ? point : [point.x, point.y];
  // Prefer the exact hit before expanding the target for a finger tap.
  const hit =
    map.queryRenderedFeatures(point, { layers })[0] ??
    map.queryRenderedFeatures(
      [
        [x - 7, y - 7],
        [x + 7, y + 7],
      ],
      { layers },
    )[0];
  const raw = hit?.properties?.route;
  const index = typeof raw === "number" ? raw : Number(raw);
  return Number.isInteger(index) && index >= 0 ? index : null;
}

export function fitDirections(
  map: CityMap,
  routes: Journey[],
  from?: Place | null,
  to?: Place | null,
): void {
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity;
  function extend([lng, lat]: Coord) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  for (const { points } of routes) points.forEach(extend);
  if (!Number.isFinite(west)) return;
  // Campus destinations can be some distance from the nearest routable road.
  if (from) extend(from.at);
  if (to) extend(to.at);

  const container = map.getContainer();
  const rect = container.getBoundingClientRect();
  const shell = container.parentElement;
  if (!shell || !rect.width || !rect.height) return;
  const panel = shell.querySelector("#map-inspector")?.getBoundingClientRect();
  let top = 24,
    left = 24,
    right = 24,
    bottom = 66;
  if (panel?.width) {
    if (panel.width > rect.width / 2) bottom = rect.bottom - panel.top + 20;
    else left = panel.right - rect.left + 20;
  }
  for (const tool of shell.querySelectorAll(
    ".nav-style, .explore-orbit, .explore-show",
  )) {
    const box = tool.getBoundingClientRect();
    if (box.height) top = Math.max(top, box.bottom - rect.top + 16);
  }
  for (const group of container.querySelectorAll(
    ".maplibregl-ctrl-bottom-right .maplibregl-ctrl-group",
  )) {
    const box = group.getBoundingClientRect();
    if (box.width && box.top < rect.bottom - bottom)
      right = Math.max(right, rect.right - box.left + 16);
  }
  // Fit the free rectangle, then offset in screen pixels so a pitched
  // camera still centers the trip above a phone's bottom sheet.
  const horizontal = Math.min(left + right, rect.width * 0.9) / 2;
  const vertical = Math.min(top + bottom, rect.height * 0.9) / 2;
  const camera = map.cameraForBounds([west, south, east, north], {
    bearing: map.getBearing(),
    maxZoom: 17.5,
    padding: {
      left: horizontal,
      right: horizontal,
      top: vertical,
      bottom: vertical,
    },
  });
  if (!camera) return;
  const pitch = Math.min(map.getPitch(), 45);
  map.easeTo({
    ...camera,
    pitch,
    zoom: (camera.zoom ?? map.getZoom()) - pitch / 120,
    offset: [(left - right) / 2, (top - bottom) / 2],
    duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 550,
  });
}
