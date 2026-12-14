import * as THREE from "three";
import { MercatorCoordinate, type ExpressionSpecification } from "maplibre-gl";
import { campus, frame, type XY, type Coord } from "@/features/realworld/geo";
import { measuredRoof } from "@/features/realworld/measured-roof";
import { burtonTower } from "@/features/realworld/campus-landmarks";
import surveys from "@/features/realworld/landmark-survey.json";

type Point = [number, number, number];

// Archived corners of OSM way 193357102, in winding order. The tower has a
// published-height model, separate from the LiDAR roof fields below.
const tower: Coord[] = [
  [-83.73863518, 42.27950664],
  [-83.73863384, 42.27938657],
  [-83.73879343, 42.27938558],
  [-83.73879477, 42.27950564],
];

export const standardHeight: ExpressionSpecification = [
  "coalesce",
  ["get", "height_m"],
  5,
];

// Batch the surveyed relief and belfry into one opaque draw. MapLibre still
// draws the lower stories, keeping them selectable like every other building.
export function campusRelief(dark: boolean) {
  const local = frame(campus);
  const origin = MercatorCoordinate.fromLngLat(campus);
  const metre = origin.meterInMercatorCoordinateUnits();
  const positions: number[] = [],
    colors: number[] = [];
  const heights: (string | number)[] = [];
  const paint = new THREE.Color();
  const vertex = ([x, h, z]: Point) => {
    const p = MercatorCoordinate.fromLngLat(local.toGeo(x, z));
    positions.push((p.x - origin.x) / metre, (origin.y - p.y) / metre, h);
    colors.push(paint.r, paint.g, paint.b);
  };
  const triangle = (a: Point, b: Point, c: Point, color: string) => {
    // MapLibre already owns the tower shaft up to its open belfry.
    if (Math.min(a[1], b[1], c[1]) < 0) return;
    paint.set(color);
    vertex(a);
    vertex(b);
    vertex(c);
  };
  const wall = dark ? "#52698c" : "#d7e2f4";
  for (const [id, record] of Object.entries(surveys)) {
    const outer = record.outline.map(([lng, lat]) => local.toLocal([lng, lat]));
    const shape = measuredRoof(id, outer, campus, record.ceiling);
    if (!shape) continue;
    const base = record.ceiling - shape.rise;
    heights.push(id, base);
    const point = ([x, z]: XY, h: number): Point => [x, h, z];
    const top = (p: XY) => point(p, base + shape.at(p));
    for (const [a, b, c] of shape.faces)
      triangle(top(a), top(b), top(c), dark ? "#7189ab" : "#ecf1ff");
    for (const [i, a] of outer.entries()) {
      const edge = shape.edge(a, outer[(i + 1) % outer.length]);
      for (let j = 1; j < edge.length; j++) {
        const p = edge[j - 1],
          q = edge[j];
        triangle(point(p, base - 0.05), point(q, base - 0.05), top(q), wall);
        triangle(point(p, base - 0.05), top(q), top(p), wall);
      }
    }
  }
  // Use the geometric piers and stepped crown, with flat cartographic
  // materials in place of the driving renderer's photographic overlay.
  burtonTower(tower.map(local.toLocal), 0, triangle, (a, b, c, d, patch) => {
    if (patch === "shaft" || patch === "belfry") return;
    triangle(a, b, c, "#ebc692");
    triangle(a, c, d, "#ebc692");
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    }),
  );
  const height: ExpressionSpecification = [
    "match",
    ["get", "id"],
    "osm/way/193357102",
    120 * 0.3048,
    ...heights,
    standardHeight,
  ];
  return { mesh, height };
}
