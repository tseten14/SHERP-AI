import { stableNumber } from "./facade-layout";
import { crossingControl } from "./crossing-control";
import { feature, pointOnFeature } from "@turf/turf";
import {
  depotRailServiceWay,
  streetLayer,
  type StreetLayer,
} from "./street-inventory";
import { localAdvisories, type LocalClosure } from "./traffic-advisories";
import restrictions from "./turn-rules.json";
import type { TurnRule } from "./ambient-lanes";
import { mappedSplit } from "./directional-lanes";
import volumes from "./traffic-volumes.json";
import { parseSpeedLimit } from "./population";
import {
  drapeTriangle,
  pavedContact,
  roadLift,
  walkFinish,
  type Paving,
} from "./ground-mesh";
import { streetModel } from "./street-models";
import {
  staticTripoSlot,
  tripoAsset,
  type TripoPlacement,
} from "./tripo-assets";
import { placeSigns } from "./place-signs";
import { bridgeDeck, supportedDeckWidth } from "./bridge-decks";
import { curbSections, pavedJunctions } from "./street-junctions";
import { offsetLine, sectionNormal, StreetFootprint } from "./street-footprint";
import { expandSidewalks } from "./population-sites";
import { Physics } from "./physics";
import { clipRoute } from "./streaming";
import { scenePlaces } from "./places";
import {
  atlasUv,
  type PhotoQuad,
  burtonTower,
  burtonHeight,
  isAngellPortico,
  angellPortico,
} from "./campus-landmarks";
import { Color, Quaternion, ShapeUtils, Vector2, Vector3 } from "three";
import {
  annArbor,
  clamp,
  frame,
  tagsOf,
  type Coord,
  type Radius,
  type WorldFeature,
  type XY,
} from "./geo";
import { MappedFrontages, shopfront } from "./mapped-frontages";
import {
  isMichiganTheaterFrontage,
  michiganTheaterApron,
  michiganTheaterRelief,
} from "./michigan-theater";
import { MappedEntrances } from "./entrances";
import { turnArrows } from "./lane-guidance";
import {
  measuredCeiling,
  measuredRoof,
  type SurveyField,
} from "./measured-roof";
import { area, roof } from "./roof";
import { foundationDrop, surfaceAt, type SurfaceGrid } from "./terrain";

type Point = [number, number, number];
type Triangle = (
  builder: Builder,
  a: Point,
  b: Point,
  c: Point,
  color: Color,
) => void;
type Builder = {
  position: number[];
  roadUV?: boolean;
  color: number[];
  uv: number[];
  depth: number[];
};
type Kind =
  | "terrain"
  | "walls"
  | "walls-house"
  | "walls-civic"
  | "walls-munger"
  | "landmark-architecture"
  | "landmark-photo"
  | "facade-trim"
  | "walls-urban"
  | "walls-stone"
  | "walls-industrial"
  | "walls-retail"
  | "entrance"
  | "roofs"
  | "road"
  | Paving
  | "lawn"
  | "path"
  | "marking"
  | "water"
  | "park"
  | StreetLayer;
export type MeshData = {
  kind: Kind;
  detailKey?: string;
  positions: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  depth: Float32Array;
};
export type Collider = {
  sourceId?: string;
  rings: XY[][];
  bottom: number;
  top: number;
  roofField?: SurveyField;
};
const counts: Record<string, (number | null)[]> = volumes;
export type ParkingArea = { id: string; rings: XY[][] };
const turnRelations: Record<string, (string | number)[][]> = restrictions.ways;
export type Road = {
  rules?: TurnRule[];
  closure?: LocalClosure;
  ambientClosed?: boolean;
  speedLimit?: number;
  aadt?: number;
  commercial?: number | null;
  id?: string;
  sidewalk?: string;
  parkingSide?: string;
  turns?: string;
  forwardLanes?: number;
  backwardLanes?: number;
  roundabout?: boolean;
  crossingSignal?: boolean;

  points: XY[];
  drive: boolean;
  kind?: string;
  width?: number;
  lanes?: number;
  oneway?: -1 | 0 | 1;
  surface?: string;
  deck?: number;
  deckProfile?: number[];
  layer?: number;
  bridge?: boolean;
};
export type WorldGeometry = ReturnType<typeof geometry>;

function tri(
  builder: Builder,
  a: Point,
  b: Point,
  c: Point,
  color: Color,
  uv?: number[],
  depth?: number,
) {
  builder.position.push(...a, ...b, ...c);
  for (let i = 0; i < 3; i++) builder.color.push(color.r, color.g, color.b);
  if (uv) builder.uv.push(...uv);
  else if (builder.roadUV) builder.uv.push(0, 0, 0, 0, 0, 0);
  if (depth !== undefined) builder.depth.push(depth, depth, depth);
}

function flatPolygon(
  builder: Builder,
  rings: XY[][],
  height: (point: XY) => number,
  color: Color,
  depth?: number,
  draw?: Triangle,
) {
  const points = rings.flat();
  const [outer, ...holes] = rings.map((ring) =>
    ring.map(([x, z]) => new Vector2(x, z)),
  );
  for (const [a, b, c] of ShapeUtils.triangulateShape(outer, holes)) {
    const pt = ([x, z]: XY): Point => [x, height([x, z]), z];
    const [p, q, r] = [pt(points[a]), pt(points[b]), pt(points[c])];
    const cross = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
    const q1 = cross > 0 ? q : r,
      r1 = cross > 0 ? r : q;
    if (draw) draw(builder, p, q1, r1, color);
    else tri(builder, p, q1, r1, color, undefined, depth);
  }
}

function roadWidth(feature: WorldFeature, tags: Record<string, string>) {
  const value = tags.width?.trim().match(/^([0-9.]+)\s*(m|ft|'|feet)?$/i);
  const width = value
    ? Number(value[1]) * (/^(ft|'|feet)$/i.test(value[2]) ? 0.3048 : 1)
    : 0;
  if (width >= 0.7 && width <= 40) return width;
  const lanes = Number(tags.lanes) || feature.properties.lanes || 0;
  const cls = tags.highway || feature.properties.subclass || "";
  if (feature.properties.drive) {
    const highway = /^(motorway|trunk)/.test(cls);
    if (Number.isInteger(lanes) && lanes > 0 && lanes <= 12)
      return lanes * (highway ? 3.65 : 3.25) + (highway ? 1.6 : 0.8);
    if (/_link$/.test(cls)) return 5;
    if (highway) return 8.9;
    if (/primary|secondary/.test(cls)) return 10.4;
    return /service/.test(cls) ? 4.9 : 7.4;
  }
  return /cycleway|crossing|pedestrian/.test(cls) ? 2.6 : 1.8;
}

function densify(points: XY[]) {
  const result = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1],
      dx = points[i][0] - x,
      dz = points[i][1] - z;
    const length = Math.hypot(dx, dz);
    if (length < 0.01) continue;
    const pieces = Math.ceil(length / 4);
    for (let p = 1; p <= pieces; p++)
      result.push([x + (dx * p) / pieces, z + (dz * p) / pieces]);
  }
  return result;
}

/** Concrete gutter and a low curb face along a mapped carriageway edge. */
function curbAndGutter(
  points: XY[],
  width: number,
  elevation: (x: number, z: number) => number,
  batch: (p: XY) => Builder,
  cap: Triangle,
  face: Triangle,
) {
  const gutter = 0.28;
  const road = roadLift;
  const top = 0.15;
  const concrete = new Color("#c4bfb2");
  const section = (index: number) => {
    const [x, z] = points[index];
    const [dx, dz] = sectionNormal(points, index);
    const across = width * 0.5;
    const out = gutter;
    return {
      left: [x + dx * across, z + dz * across] as XY,
      right: [x - dx * across, z - dz * across] as XY,
      leftOuter: [x + dx * (across + out), z + dz * (across + out)] as XY,
      rightOuter: [x - dx * (across + out), z - dz * (across + out)] as XY,
    };
  };
  let previous = section(0);
  for (let i = 1; i < points.length; i++) {
    const next = section(i);
    const builder = batch(points[i]);
    const at = (point: XY, height: number): Point => [
      point[0],
      elevation(point[0], point[1]) + height,
      point[1],
    ];
    for (const [innerA, innerB, outerA, outerB] of [
      [previous.left, next.left, previous.leftOuter, next.leftOuter],
      [previous.right, next.right, previous.rightOuter, next.rightOuter],
    ] as const) {
      cap(builder, at(innerA, top), at(outerA, top), at(innerB, top), concrete);
      cap(builder, at(innerB, top), at(outerA, top), at(outerB, top), concrete);
      face(
        builder,
        at(innerA, road),
        at(innerB, road),
        at(innerA, top),
        concrete,
      );
      face(
        builder,
        at(innerB, road),
        at(innerB, top),
        at(innerA, top),
        concrete,
      );
    }
    previous = next;
  }
}

function ribbon(
  points: XY[],
  width: number,
  height: (p: XY) => number,
  paint: Color,
  batch: (p: XY) => Builder,
  dashed = false,
  draw: Triangle = tri,
  lanes = 0,
) {
  let previous: [Point, Point] | null = null;
  let distance = 0;
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i],
      from = points[Math.max(0, i - 1)];
    const [nx, nz] = sectionNormal(points, i);
    const a: XY = [x + (nx * width) / 2, z + (nz * width) / 2],
      b: XY = [x - (nx * width) / 2, z - (nz * width) / 2];
    const cross: [Point, Point] = [
      [a[0], height(a), a[1]],
      [b[0], height(b), b[1]],
    ];
    if (previous) {
      const builder = batch([x, z]);
      const start = builder.position.length;
      const length = Math.hypot(x - from[0], z - from[1]);
      const section = (t: number) =>
        previous!.map((point, side): Point => {
          const end = cross[side];
          return [
            point[0] + (end[0] - point[0]) * t,
            point[1] + (end[1] - point[1]) * t,
            point[2] + (end[2] - point[2]) * t,
          ];
        });
      const strip = (a: Point[], b: Point[]) => {
        draw(builder, a[0], b[0], a[1], paint);
        draw(builder, a[1], b[0], b[1], paint);
      };
      if (dashed && length > 1e-5) {
        // Phase is based on distance, independent of the spacing of mapped vertices.
        const period = 9;
        for (
          let dash = Math.floor(distance / period) * period;
          dash < distance + length;
          dash += period
        ) {
          const first = Math.max(0, dash - distance);
          const last = Math.min(length, dash + 3 - distance);
          if (last > first)
            strip(section(first / length), section(last / length));
        }
      } else if (!dashed) strip(previous, cross);
      distance += length;
      if (lanes && builder.roadUV) {
        // Project onto the segment normal. At a miter the end section is
        // oblique, so projecting against it displaces tracks at the far end.
        const sx = (z - from[1]) / (length || 1),
          sz = (from[0] - x) / (length || 1);
        for (let j = start; j < builder.position.length; j += 3) {
          const across = clamp(
            width / 2 +
              (builder.position[j] - x) * sx +
              (builder.position[j + 2] - z) * sz,
            0,
            width,
          );
          builder.uv[(j / 3) * 2] = (lanes * across) / width;
          builder.uv[(j / 3) * 2 + 1] = 1;
        }
      }
    }
    previous = cross;
  }
}

export function geometry(
  center: Coord,
  radius: Radius,
  features: WorldFeature[],
  dem: (x: number, z: number) => number,
  hasTerrain = true,
  detailed = false,
) {
  const project = frame(center);
  const closures = localAdvisories(center, Date.now());
  const centerPaint = new Set<Road>();
  const groundStrips: Array<() => void> = [];
  const separators = new Map<Road, Array<(line: XY[]) => void>>();
  const foundations: Collider[] = [];
  const shoppingStreets = new Set<Road>();
  const frontages = new MappedFrontages(features, project.toLocal);
  const entrances = new MappedEntrances(features, project.toLocal, radius);
  const inAnnArbor = annArbor(project.bounds(radius));
  // Keep the 2 km scene's 25 m terrain spacing across the larger window.
  const steps = Math.min(
    radius === 5000 ? 400 : 160,
    Math.ceil((radius * 2) / 7),
  );
  const grid: SurfaceGrid = {
    size: radius,
    steps,
    heights: new Float32Array((steps + 1) ** 2),
  };
  const batches = new Map<
    string,
    { kind: Kind; detailKey?: string; data: Builder }
  >();
  const tripo: Record<string, TripoPlacement[]> = {};
  const buildingAsset = tripoAsset("building");
  const colliders: Collider[] = [],
    barriers: Collider[] = [],
    roads: Road[] = [],
    curbed: Road[] = [],
    parkingAreas: ParkingArea[] = [],
    trees: Point[] = [];
  let buildings = 0,
    mappedHeights = 0,
    lidarHeights = 0,
    estimatedHeights = 0;
  let theaterFrontage: [XY, XY] | undefined;
  const ground = new Color("#4a5038"),
    park = new Color("#586c42"),
    water = new Color("#285b6c");
  const pavement = new Color("#737578"),
    sidewalk = new Color("#a6a49a");
  const centerStripe = new Color("#e3b54c");
  const get = (kind: Kind, [x, z]: XY, detailKey?: string) => {
    const key = detailKey
      ? kind + "/" + detailKey
      : [kind, Math.floor(x / 180), Math.floor(z / 180)].join("/");
    let entry = batches.get(key);
    if (!entry) {
      entry = {
        kind,
        detailKey,
        data: {
          position: [],
          color: [],
          uv: [],
          depth: [],
          roadUV: kind === "road",
        },
      };
      batches.set(key, entry);
    }
    return entry.data;
  };
  const step = (radius * 2) / steps;
  for (let j = 0; j <= steps; j++)
    for (let i = 0; i <= steps; i++)
      grid.heights[j * (steps + 1) + i] = dem(
        -radius + i * step,
        -radius + j * step,
      );
  const yAt = (x: number, z: number) => surfaceAt(grid, x, z);
  const drape =
    (offset: number): Triangle =>
    (builder, a, b, c, color) =>
      drapeTriangle(grid, a, b, c, offset, (pa, pb, pc) =>
        tri(builder, pa, pb, pc, color),
      );
  // Draw ground strips only once all street widths and ground-floor footprints are known.
  const outside =
    (draw: Triangle, buildingsOnly = false): Triangle =>
    (builder, a, b, c, color) =>
      exclusion.clip(
        a,
        b,
        c,
        (p, q, r) => draw(builder, p, q, r, color),
        buildingsOnly,
      );
  const roadSurface = outside(drape(roadLift), true),
    lanePaint = outside(drape(0.097), true),
    walkSurface = outside(drape(0.15)),
    plazaSurface = outside(drape(0.135));
  // Paint sits just above the asphalt. The previous 8.5 cm gap read as a floating stripe.
  const markings = drape(0.09),
    waterSurface = drape(0.035),
    parkSurface = drape(0.025),
    lotSurface = drape(0.06);
  const crossStripe = new Color("#e1dfd1"),
    gravel = new Color("#978d74");

  for (let j = 0; j < steps; j++)
    for (let i = 0; i < steps; i++) {
      const x = -radius + i * step,
        z = -radius + j * step;
      const point = (a: number, b: number): Point => [a, yAt(a, b), b];
      const [a, b, c, d] = [
        point(x, z),
        point(x + step, z),
        point(x, z + step),
        point(x + step, z + step),
      ];
      const terrain = get("terrain", [x, z]);
      tri(terrain, a, c, b, ground);
      tri(terrain, c, d, b, ground);
      // A short vertical skirt hides the seam against the surrounding relief mesh.
      const skirt = (p: Point, q: Point) => {
        const drop = 6;
        const p0: Point = [p[0], p[1] - drop, p[2]];
        const q0: Point = [q[0], q[1] - drop, q[2]];
        tri(terrain, p, p0, q, ground);
        tri(terrain, q, p0, q0, ground);
      };
      if (i === 0) skirt(a, c);
      if (i === steps - 1) skirt(b, d);
      if (j === 0) skirt(a, b);
      if (j === steps - 1) skirt(c, d);
    }

  const near = ([x, z]: XY) =>
    Math.max(Math.abs(x), Math.abs(z)) <= radius + 0.5;
  const pos = (p: number[]) => project.toLocal([p[0], p[1]]);
  const intersects = (points: XY[], padding = 0) => {
    if (!points.length) return false;
    let west = Infinity,
      east = -Infinity,
      north = Infinity,
      south = -Infinity;
    for (const [x, z] of points) {
      west = Math.min(west, x);
      east = Math.max(east, x);
      north = Math.min(north, z);
      south = Math.max(south, z);
    }
    const edge = radius + padding;
    return west <= edge && east >= -edge && north <= edge && south >= -edge;
  };
  const streetCounts: Record<StreetLayer, number> = {
    furniture: 0,
    transit: 0,
    traffic: 0,
    barriers: 0,
    parking: 0,
  };
  const streetSeen = new Set<string>();
  const covers: { layer: StreetLayer; at: number[] }[] = [];
  const modelPaint = new Map<string, Color>();
  const addModel = (
    kind: string,
    layer: StreetLayer,
    at: number[],
    direction?: string,
    contact?: ReturnType<typeof pavedContact>,
  ) => {
    const point = pos(at);
    if (!near(point)) return;
    const key = [kind, at[0].toFixed(5), at[1].toFixed(5)].join("/");
    if (streetSeen.has(key)) return;
    const [x, z] = point;
    const detail = staticTripoSlot(kind);
    const detailKey =
      detail &&
      [layer, detail.slot, Math.floor(x / 48), Math.floor(z / 48)].join("/");
    const batch = get(layer, point, detailKey);
    // Recess the body so the lid sits just above the local pavement plane.
    const y = contact ? contact.height - 0.02 : yAt(x, z);
    let onSurface: ((p: Point) => Point) | undefined;
    if (contact) {
      const tilt = new Quaternion().setFromUnitVectors(
        new Vector3(0, 1, 0),
        new Vector3(...contact.up).normalize(),
      );
      const origin = new Vector3(x, y, z);
      onSurface = (p) =>
        new Vector3(...p)
          .sub(origin)
          .applyQuaternion(tilt)
          .add(origin)
          .toArray();
    }
    const rendered = streetModel(kind, [x, y, z], (a, b, c, hex) => {
      let color = modelPaint.get(hex);
      if (!color) {
        color = new Color(hex);
        modelPaint.set(hex, color);
      }
      if (onSurface)
        tri(batch, onSurface(a), onSurface(b), onSurface(c), color);
      else tri(batch, a, b, c, color);
    });
    if (rendered) {
      if (detail && detailKey) {
        const {
          slot,
          dimensions: [width, height, depth],
        } = detail;
        const bearing = direction?.trim() ? Number(direction) : NaN;
        const orient =
          slot === "stop" ||
          slot === "bench" ||
          slot === "bus_stop" ||
          slot === "parking_meter";
        const yaw =
          orient && Number.isFinite(bearing)
            ? Math.PI - (bearing * Math.PI) / 180
            : slot === "stop"
              ? Math.PI
              : 0;
        (tripo[detailKey] ??= []).push({
          slot,
          layer,
          x,
          z,
          y,
          dimensions: [width, height, depth],
          yaw,
          ...(contact && { up: contact.up }),
        });
      }
      streetSeen.add(key);
      streetCounts[layer]++;
    }
  };
  const fence = new Color("#75877e"),
    wall = new Color("#93938b");
  for (const f of features) {
    const p = f.properties,
      shape = f.geometry,
      tags = tagsOf(f),
      cls = p.subclass ?? "";
    if (!shape || p.outline_only) continue;
    const hash = stableNumber(p.id ?? "");
    const detailLayer = streetLayer(p.class ?? "", cls);
    if (shape.type === "Point") {
      const point = pos(shape.coordinates),
        [x, z] = point;
      if (!near(point)) continue;
      if (cls === "tree" && !/vacant|stump|removed|dead/i.test(p.name ?? "")) {
        // A saved scene has the full inventory. Limiting it to the first
        // records by ID leaves entire neighborhoods without street trees.
        if (!detailed && trees.length >= 9500) continue;
        const h = clamp(Number(tags.height) || 5.5 + hash * 6.5, 2.5, 32);
        trees.push([x, z, h]);
      }
      if (
        detailLayer &&
        detailLayer !== "barriers" &&
        detailLayer !== "parking"
      ) {
        if (cls === "manhole")
          covers.push({ layer: detailLayer, at: shape.coordinates });
        else addModel(cls, detailLayer, shape.coordinates, tags.direction);
      }
      continue;
    }
    if (shape.type === "LineString" || shape.type === "MultiLineString") {
      if (detailLayer === "barriers") {
        let rendered = false;
        const height = cls === "kerb" ? 0.16 : cls === "fence" ? 1.12 : 0.85;
        const paint = cls === "fence" ? fence : wall;
        for (const line of shape.type === "LineString"
          ? [shape.coordinates]
          : shape.coordinates)
          for (const clipped of clipRoute(line.map(pos), radius)) {
            const points = densify(clipped);
            for (let i = 1; i < points.length; i++) {
              const a = points[i - 1],
                b = points[i];
              const floor = ([x, z]: XY, offset: number): Point => [
                x,
                yAt(x, z) + offset,
                z,
              ];
              const batch = get("barriers", a);
              const rail = cls === "guard_rail" || cls === "handrail";
              const pa = floor(a, rail ? height - 0.17 : 0),
                pb = floor(b, rail ? height - 0.17 : 0),
                qa = floor(a, height),
                qb = floor(b, height);
              tri(batch, pa, pb, qa, paint);
              tri(batch, pb, qb, qa, paint);
              // Use the rendered line and endpoint heights. Keep kerbs and
              // handrails out of the vehicle footprint and building inventory.
              if (
                ["fence", "wall", "retaining_wall", "guard_rail"].includes(cls)
              ) {
                const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
                const nx = (0.05 * (a[1] - b[1])) / length;
                const nz = (0.05 * (b[0] - a[0])) / length;
                barriers.push({
                  sourceId: p.id,
                  bottom: Math.min(pa[1], pb[1]) - 0.05,
                  top: Math.max(qa[1], qb[1]),
                  rings: [
                    [
                      [a[0] + nx, a[1] + nz],
                      [b[0] + nx, b[1] + nz],
                      [b[0] - nx, b[1] - nz],
                      [a[0] - nx, a[1] - nz],
                    ],
                  ],
                });
              }
              if (rail) {
                const dx = b[0] - a[0],
                  dz = b[1] - a[1];
                const length = Math.hypot(dx, dz);
                if (length > 0) {
                  const end: XY = [
                    a[0] + (dx / length) * 0.08,
                    a[1] + (dz / length) * 0.08,
                  ];
                  tri(batch, floor(a, 0), floor(end, 0), qa, paint);
                  tri(batch, floor(end, 0), floor(end, height), qa, paint);
                }
              }
              rendered = true;
            }
          }
        if (rendered) streetCounts.barriers++;
        continue;
      }
      if (
        p.class === "ground" &&
        cls === "railway" &&
        (!tags.tunnel || tags.tunnel === "no")
      ) {
        const gauge = Number(tags.gauge) / 1000;
        const spacing = gauge > 0.3 && gauge < 2.5 ? gauge : 1.435;
        for (const line of shape.type === "LineString"
          ? [shape.coordinates]
          : shape.coordinates) {
          for (const part of clipRoute(line.map(pos), radius)) {
            const points = densify(part);
            ribbon(
              points,
              spacing + 1.4,
              (pt) => yAt(...pt) + 0.1,
              gravel,
              (pt) => get("transit", pt),
              false,
              drape(0.15),
            );
            for (const side of [-1, 1])
              ribbon(
                offsetLine(points, side * spacing * 0.5),
                0.095,
                (pt) => yAt(...pt) + 0.16,
                wall,
                (pt) => get("transit", pt),
                false,
                markings,
              );
          }
        }
        continue;
      }
      if (
        p.class !== "ground" ||
        cls === "railway" ||
        (!p.drive &&
          !/sidewalk|footway|crossing|path|pedestrian|cycleway|steps|track/.test(
            cls,
          ))
      )
        continue;
      if (tags.tunnel && tags.tunnel !== "no") continue;
      for (const line of shape.type === "LineString"
        ? [shape.coordinates]
        : shape.coordinates) {
        for (const retained of clipRoute(line.map(pos), radius)) {
          const points = densify(retained);
          if (points.length < 2) continue;
          const drive = Boolean(p.drive);
          // A bridge tag conveys connectivity, not an observed deck elevation.
          // Keep the surface on the available DEM until a deck profile is supplied.
          const bridge = Boolean(tags.bridge && tags.bridge !== "no");
          const oneway =
            tags.oneway === "-1"
              ? -1
              : /^(yes|true|1)$/.test(tags.oneway ?? "") ||
                  (!tags.oneway &&
                    (tags.junction === "roundabout" || cls === "motorway"))
                ? 1
                : 0;
          const laneCount = Number(tags.lanes || p.lanes);
          const lanes =
            Number.isInteger(laneCount) && laneCount >= 1 && laneCount <= 12
              ? laneCount
              : undefined;
          const split =
            drive &&
            !oneway &&
            lanes &&
            !tags["lanes:forward"] &&
            !tags["lanes:backward"] &&
            !tags["lanes:both_ways"]
              ? mappedSplit(p.id, line, lanes)
              : undefined;
          const forward = Number(tags["lanes:forward"] ?? split);
          const backward = Number(
            tags["lanes:backward"] ??
              (split && lanes ? lanes - split : undefined),
          );
          const width = roadWidth(f, tags);
          const deck =
            bridge && hasTerrain
              ? bridgeDeck(p.id, project.toLocal, yAt, radius, retained)
              : undefined;
          const pavementHeight = (at: XY) => (deck ? deck(at) : yAt(...at));
          const crossing = cls === "crossing" || tags.footway === "crossing";
          const paint: Array<(line: XY[]) => void> = [];
          const surface = (at: XY) =>
            pavementHeight(at) + (crossing ? 0.14 : drive ? roadLift : 0.12);
          const finish = walkFinish(tags.surface ?? "", cls, drive);
          const paved = finish === "road" || finish === "road-concrete";
          const junctionPaint =
            inAnnArbor &&
            !deck &&
            paved &&
            lanes === 2 &&
            (p.name === "East Liberty Street" ||
              p.name === "South State Street");
          // A crossing centreline is a walking link. Its mapped width alone
          // does not imply a solid band of paint across the asphalt.
          if (!crossing) {
            const surfaceStrip = () =>
              ribbon(
                drive && !deck ? retained : points,
                width,
                surface,
                finish === "gravel" ? gravel : drive ? pavement : sidewalk,
                (at) => get(finish, at),
                false,
                deck
                  ? tri
                  : bridge || Number(tags.layer)
                    ? drape(drive ? roadLift : 0.15)
                    : drive
                      ? roadSurface
                      : walkSurface,
                drive && finish === "road" ? lanes : 0,
              );
            if (deck) surfaceStrip();
            else groundStrips.push(surfaceStrip);
          }
          if (deck) {
            // Exposed edge and underside are illustrative structural thickness.
            const girder = new Color("#828784");
            const slabWidth = supportedDeckWidth(p.id, width);
            const margin = (slabWidth - width) / 2;
            for (const side of [-1, 1]) {
              const edge = offsetLine(points, side * slabWidth * 0.5);
              if (margin > 0.18) {
                const shoulder = offsetLine(
                  points,
                  side * (width / 2 + margin / 2),
                );
                ribbon(
                  shoulder,
                  margin + 0.03,
                  (at) => deck(at) + 0.13,
                  sidewalk,
                  (at) => get("concrete", at),
                );
              }
              for (let i = 1; i < edge.length; i++) {
                const a = edge[i - 1],
                  b = edge[i],
                  ya = deck(a) + 0.13,
                  yb = deck(b) + 0.13;
                const pa: Point = [a[0], ya, a[1]],
                  pb: Point = [b[0], yb, b[1]],
                  qa: Point = [a[0], ya - 0.48, a[1]],
                  qb: Point = [b[0], yb - 0.48, b[1]];
                const batch = get("concrete", a);
                tri(batch, pa, pb, qb, girder);
                tri(batch, pa, qb, qa, girder);
              }
            }
            ribbon(
              points,
              slabWidth,
              (at) => deck(at) - 0.48,
              girder,
              (at) => get("concrete", at),
            );
          }
          if (crossing) {
            streetCounts.traffic++;
            if (
              /^(zebra|ladder|continental)(?:$|:)/.test(
                tags["crossing:markings"] ?? tags.crossing ?? "",
              )
            ) {
              // The crossing centerline is mapped. Stripe dimensions are a rendering convention.
              let offset = 0;
              for (let i = 1; i < points.length; i++) {
                const a = points[i - 1],
                  b = points[i],
                  length = Math.hypot(b[0] - a[0], b[1] - a[1]);
                for (; offset + 0.23 <= length; offset += 0.52) {
                  const at = (d: number): XY => [
                    a[0] + ((b[0] - a[0]) * d) / length,
                    a[1] + ((b[1] - a[1]) * d) / length,
                  ];
                  ribbon(
                    [at(offset), at(offset + 0.23)],
                    width * 0.89,
                    (pt) => surface(pt) + 0.02,
                    crossStripe,
                    (pt) => get("traffic", pt),
                    false,
                    deck ? tri : markings,
                  );
                }
                offset = Math.max(0, offset - length);
              }
            }
          }
          if (drive && lanes && lanes > 1 && tags["lane_markings"] !== "no") {
            const side =
              tags.driving_side ?? (inAnnArbor ? "right" : undefined);
            const forwardLanes =
              Number.isInteger(forward) && forward > 0 && forward < lanes
                ? forward
                : Number.isInteger(backward) && backward > 0 && backward < lanes
                  ? lanes - backward
                  : undefined;
            const division =
              forwardLanes && side
                ? side === "left"
                  ? forwardLanes
                  : lanes - forwardLanes
                : lanes % 2 === 0
                  ? lanes / 2
                  : undefined;
            for (let lane = 1; lane < lanes; lane++) {
              // Lane counts are mapped; width, separator position and paint are schematic.
              const centerline = !oneway && lane === division;
              // Local center paint is clipped at junctions after all roads are known.
              if (centerline && junctionPaint) continue;
              const stripe = (line: XY[]) =>
                ribbon(
                  offsetLine(line, width * (lane / lanes - 0.5)),
                  centerline ? 0.16 : 0.13,
                  (pt) => surface(pt) + 0.022,
                  centerline && inAnnArbor ? centerStripe : crossStripe,
                  (at) => get("marking", at),
                  !centerline,
                  deck ? tri : lanePaint,
                );
              if (deck) stripe(points);
              else paint.push(stripe);
            }
          }
          if (
            drive &&
            lanes &&
            tags["turn:lanes"] &&
            tags.lane_markings !== "no"
          ) {
            // Never anchor an arrow at the edge of a clipped streaming window.
            const endpoint = pos(oneway < 0 ? line[0] : line[line.length - 1]);
            const last =
              oneway < 0 ? retained[0] : retained[retained.length - 1];
            if (
              Math.hypot(endpoint[0] - last[0], endpoint[1] - last[1]) < 0.02
            ) {
              const arrows = () => {
                for (const polygon of turnArrows(
                  retained,
                  tags,
                  width,
                  lanes,
                  oneway,
                ))
                  flatPolygon(
                    get("marking", polygon[0]),
                    [polygon],
                    (at) => surface(at) + 0.022,
                    crossStripe,
                    undefined,
                    deck ? tri : lanePaint,
                  );
              };
              if (deck) arrows();
              else groundStrips.push(arrows);
            }
          }
          const count = counts[p.id ?? ""];
          const access = drive
            ? (tags.motor_vehicle ?? tags.vehicle ?? tags.access)
            : (tags.foot ?? tags.access);
          const road: Road = {
            closure: drive ? closures.get(p.name ?? "") : undefined,
            rules: turnRelations[p.id ?? ""]?.map(
              ([lon, lat, to, movement, except]) => ({
                at: project.toLocal([Number(lon), Number(lat)]),
                to: String(to),
                restriction: String(movement),
                except: String(except),
              }),
            ),
            id: p.id,
            speedLimit: parseSpeedLimit(tags.maxspeed),
            aadt: count?.[0] ?? undefined,
            commercial: count?.[1],
            ambientClosed:
              p.id === depotRailServiceWay ||
              /^(no|private|customers|delivery|agricultural|forestry)$/.test(
                access ?? "",
              ) ||
              !!(tags.construction && tags.construction !== "no") ||
              cls === "construction",
            sidewalk:
              tags.sidewalk ??
              (tags["sidewalk:both"] === "yes"
                ? "both"
                : tags["sidewalk:right"] === "yes"
                  ? "right"
                  : tags["sidewalk:left"] === "yes"
                    ? "left"
                    : undefined),
            parkingSide: ["both", "right", "left"].find((side) =>
              /^(lane|street_side|parallel|marked|on_street)$/.test(
                tags["parking:" + side] ?? tags["parking:lane:" + side] ?? "",
              ),
            ),
            forwardLanes: forward || undefined,
            backwardLanes: backward || undefined,
            turns: tags["turn:lanes"],
            roundabout: tags.junction === "roundabout",
            points: deck ? points : retained,
            ...(deck
              ? { deckProfile: points.map((at) => deck(at) - yAt(...at)) }
              : {}),
            drive: drive && p.id !== depotRailServiceWay,
            kind: crossing ? "crossing" : cls,
            crossingSignal: crossing ? crossingControl(tags) : undefined,
            width,
            lanes,
            oneway,
            surface: tags.surface,
            deck: 0,
            layer: Number(tags.layer) || 0,
            bridge,
          };
          roads.push(road);
          if (paint.length) separators.set(road, paint);
          if (drive && !crossing && !deck && paved) {
            curbed.push(road);
            if (junctionPaint && tags.lane_markings !== "no" && !oneway)
              centerPaint.add(road);
            if (
              inAnnArbor &&
              /^(East Liberty|South State|South Main|South University|East William) (Street|Avenue)$/.test(
                p.name ?? "",
              )
            )
              shoppingStreets.add(road);
          }
        }
      }
      continue;
    }
    if (shape.type !== "Polygon" && shape.type !== "MultiPolygon") continue;
    if (detailLayer === "transit" && cls === "bicycle_parking") {
      addModel(
        cls,
        detailLayer,
        pointOnFeature(feature(shape)).geometry.coordinates,
      );
      continue;
    }
    let parkingDrawn = false;
    for (const polygon of shape.type === "Polygon"
      ? [shape.coordinates]
      : shape.coordinates) {
      const rings = polygon
        .map((ring) => ring.slice(0, -1).map(pos))
        .filter((ring) => ring.length >= 3);
      if (!rings.length) continue;
      const outer = rings[0];
      const centerLocal = outer.reduce<XY>(
        (out, [x, z]) => [out[0] + x / outer.length, out[1] + z / outer.length],
        [0, 0],
      );
      if (!intersects(outer, 5)) continue;
      if (p.class !== "buildings") {
        // Surface polygons carry width and holes that cannot be recovered from footway lines.
        // Draw their mapped finish above schematic centreline ribbons through the same plaza.
        if (
          p.class === "ground" &&
          /^(pedestrian|footway|sidewalk|path|service|cycleway)$/.test(cls)
        ) {
          const kind = walkFinish(
            tags.surface ?? "",
            cls,
            Boolean(p.drive) || cls === "service",
          );
          groundStrips.push(() =>
            flatPolygon(
              get(kind, centerLocal),
              rings,
              (at) => yAt(...at),
              sidewalk,
              undefined,
              plazaSurface,
            ),
          );
          continue;
        }
        const isWater = /water|riverbank|reservoir|pond|lake|basin/.test(cls),
          parking = cls === "parking";
        if (
          !isWater &&
          !parking &&
          !/park|garden|grass|wood|forest|meadow|pitch|scrub|cemetery/.test(cls)
        )
          continue;
        flatPolygon(
          get(
            isWater
              ? "water"
              : parking
                ? "parking"
                : /^(grass|meadow|lawn)$/.test(cls)
                  ? "lawn"
                  : "park",
            centerLocal,
          ),
          rings,
          (at) => yAt(...at) + (isWater ? 0.1 : parking ? 0.14 : 0.075),
          isWater ? water : parking ? pavement : park,
          undefined,
          isWater ? waterSurface : parking ? lotSurface : parkSurface,
        );
        if (
          parking &&
          !/underground|multi-storey|rooftop/.test(tags.parking ?? "") &&
          tags.access !== "no" &&
          (!tags.building || tags.building === "no") &&
          !Number(tags.layer) &&
          !/garage|parking structure/i.test(p.name ?? "")
        )
          parkingAreas.push({ id: p.id ?? String(parkingAreas.length), rings });
        parkingDrawn ||= parking;
        continue;
      }
      const footprint = Math.abs(area(outer));
      if (footprint < 2) continue;
      const base = clamp(Number(p.base_m ?? tags.min_height) || 0, 0, 450);
      const levels = Number(tags["building:levels"]);
      const explicitHeight = Number(tags.height?.replace(/ *m$/, ""));
      const levelHeight =
        Number.isInteger(levels) && levels > 0 && levels <= 100
          ? levels * 3.1
          : 0;
      let landmarkPaint:
        ((a: Point, b: Point, c: Point, hex: string) => void) | undefined;
      let photo: PhotoQuad | undefined;
      if (p.landmark) {
        const photos = get("landmark-photo", centerLocal),
          white = new Color(0xffffff);
        photo = (p, q, r, s, patch, rect = [0, 0, 1, 1]) => {
          const [l, b, u, t] = rect,
            lb = atlasUv(patch, l, b),
            rb = atlasUv(patch, u, b),
            rt = atlasUv(patch, u, t),
            lt = atlasUv(patch, l, t);
          tri(photos, p, q, r, white, [...lb, ...rb, ...rt]);
          tri(photos, p, r, s, white, [...lb, ...rt, ...lt]);
        };
        const batch = get("landmark-architecture", centerLocal);
        landmarkPaint = (a, b, c, hex) => {
          let color = modelPaint.get(hex);
          if (!color) {
            color = new Color(hex);
            modelPaint.set(hex, color);
          }
          tri(batch, a, b, c, color);
        };
        if (p.landmark === "Burton Memorial Tower") {
          const bottom = yAt(...centerLocal);
          burtonTower(outer, bottom, landmarkPaint, photo);
          colliders.push({
            sourceId: p.id,
            rings,
            bottom: bottom - 5,
            top: bottom + burtonHeight,
          });
          foundations.push(colliders.at(-1)!);
          mappedHeights++;
          buildings++;
          continue;
        }
      }
      const surveyedHeight =
        !base &&
        rings.length === 1 &&
        (p.height_basis === "Estimated from footprint area" ||
          p.height_basis === "Estimated from OSM levels" ||
          /USGS lidar/i.test(p.height_basis ?? ""))
          ? measuredCeiling(p.id, outer, center)
          : undefined;
      const total = clamp(
        surveyedHeight ||
          Number(p.height_m) ||
          (explicitHeight > 0 ? explicitHeight : levelHeight) ||
          3 + Math.min(19, Math.sqrt(footprint) * 0.13),
        base + 0.5,
        560,
      );
      // A vertex average is biased toward finely traced corners and can
      // land in a courtyard. Use a boundary-length weighted terrain datum
      // for unsurveyed ground floors, stable under edge subdivision.
      let reference = yAt(...centerLocal);
      if (
        !base &&
        !p.landmark &&
        !surveyedHeight &&
        !/lidar/i.test(p.height_basis ?? "")
      ) {
        let sum = 0,
          perimeter = 0;
        for (let i = 0; i < outer.length; i++) {
          const [x, z] = outer[i],
            [u, v] = outer[(i + 1) % outer.length];
          const length = Math.hypot(u - x, v - z);
          sum += length * yAt((x + u) / 2, (z + v) / 2);
          perimeter += length;
        }
        if (perimeter) reference = sum / perimeter;
      }
      const height = total - base;
      const bottom = reference + base;
      const house =
        /^(house|detached|semidetached_house|bungalow|terrace)$/.test(cls);
      const civic = /^(university|school|civic|public|college|library)$/.test(
        cls,
      );
      // Preserve sourced roof shapes. A small convex house with no roof tag
      // uses an illustrative ridge below the existing total-height envelope.
      const inferredGable =
        house && footprint < 280 && height < 13 && outer.length <= 7;
      const measured =
        !base && rings.length === 1
          ? measuredRoof(p.id, outer, center, height)
          : undefined;
      const profile =
        measured ??
        (rings.length > 1
          ? roof(outer, "flat", height, 0)
          : roof(
              outer,
              tags["roof:shape"] || (inferredGable ? "gabled" : "flat"),
              height,
              parseFloat(tags["roof:height"] ?? ""),
            ));
      const eaves = bottom + height - profile.rise;
      const floorHeight =
        Number.isInteger(levels) && levels > 0 && levels <= 100
          ? clamp((height - profile.rise) / levels, 2.5, 5.5)
          : 3;
      const material =
        tags["building:material"] ??
        (p.landmark === "Angell Hall" ? "limestone" : "");
      const face =
        p.id === "osm/way/382245086"
          ? "walls-munger"
          : /^(industrial|warehouse|hangar|manufacture|factory)$/.test(cls) ||
              /^(metal|metal_sheet|steel)$/.test(material)
            ? "walls-industrial"
            : /^(retail|supermarket|kiosk)$/.test(cls) && !material
              ? "walls-retail"
              : /stone|limestone|sandstone|granite/.test(material) ||
                  /^(tower|church|cathedral|chapel)$/.test(cls)
                ? "walls-stone"
                : /glass/.test(material) ||
                    (!material &&
                      height >= 22 &&
                      /office|commercial|apartments|hotel/.test(cls))
                  ? "walls-urban"
                  : house && !material
                    ? "walls-house"
                    : civic
                      ? "walls-civic"
                      : "walls";
      const retailFront =
        !base &&
        !tags["building:part"] &&
        !tags.amenity &&
        (/^(commercial|retail|supermarket|mixed_use)$/.test(cls) ||
          Boolean(tags.shop && tags.shop !== "no"));
      let detailKey: string | undefined;
      if (
        buildingAsset &&
        buildingAsset.feature_id === p.id &&
        shape.type === "Polygon" &&
        rings.length === 1 &&
        !base &&
        !p.landmark
      ) {
        const xs = outer.map(([x]) => x);
        const zs = outer.map(([, z]) => z);
        const west = Math.min(...xs),
          east = Math.max(...xs);
        const north = Math.min(...zs),
          south = Math.max(...zs);
        const width = east - west,
          depth = south - north;
        if (width > 0 && depth > 0 && footprint / (width * depth) >= 0.9) {
          detailKey = "building";
          tripo[detailKey] = [
            {
              slot: "building",
              layer: "buildings",
              x: (west + east) / 2,
              y: bottom,
              z: (north + south) / 2,
              dimensions: [width, height, depth],
              yaw: 0,
            },
          ];
        }
      }
      const walls = get(face, centerLocal, detailKey),
        tops = get("roofs", centerLocal, detailKey);
      const mapColor = tags["building:colour"];
      const color = new Color(
        /^#[0-9a-fA-F]{6}$/.test(mapColor ?? "")
          ? mapColor
          : hash > 0.74
            ? "#7d8d91"
            : hash > 0.46
              ? "#ad9c88"
              : hash > 0.16
                ? "#a49081"
                : "#a9a69b",
      );
      // Overlapping outlines and parts can describe the same facade. Favor the
      // part at shared depths and keep the tie-break independent of camera motion.
      const isPart = Boolean(
        tags["building:part"] && tags["building:part"] !== "no",
      );
      const depth = ((isPart ? -1 : 1) + hash) * 1.6e-6;
      const roofColor = tags["roof:colour"] ?? p.roofSample?.hex;
      const slab = new Color(
        /^#[0-9a-f]{6}$/i.test(roofColor ?? "")
          ? roofColor
          : /tile|clay/.test(tags["roof:material"] ?? "")
            ? "#967767"
            : face === "walls-industrial"
              ? "#a4aaa9"
              : hash > 0.55
                ? "#647473"
                : "#727670",
      );
      for (const face of profile.faces)
        flatPolygon(
          tops,
          measured || profile.rise ? [face] : rings,
          (at) => eaves + profile.at(at),
          slab,
          depth,
        );
      const seam = p.seamBounds;
      for (let ringIndex = 0; ringIndex < rings.length; ringIndex++) {
        const outline = rings[ringIndex];
        // In the X/Z plane the left side of each edge is the rendered front.
        const ring =
          area(outline) < 0 === (ringIndex === 0)
            ? outline
            : [...outline].reverse();
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i],
            b = ring[(i + 1) % ring.length];
          const theaterFront =
            ringIndex === 0 &&
            !base &&
            !isPart &&
            isMichiganTheaterFrontage(p.id, a, b, project.toLocal);
          if (seam) {
            const ga = project.toGeo(...a),
              gb = project.toGeo(...b);
            if (
              [0, 1, 2, 3].some(
                (axis) =>
                  Math.abs(ga[axis % 2] - seam[axis]) < 2e-7 &&
                  Math.abs(gb[axis % 2] - seam[axis]) < 2e-7,
              )
            )
              continue;
          }
          if (
            !theaterFront &&
            !profile.rise &&
            ringIndex === 0 &&
            !isPart &&
            (face === "walls-civic" ||
              face === "walls-retail" ||
              face === "walls-stone") &&
            height > 4
          ) {
            const dx = b[0] - a[0],
              dz = b[1] - a[1],
              length = Math.hypot(dx, dz);
            if (length > 2) {
              const ox = (-dz / length) * 0.17,
                oz = (dx / length) * 0.17,
                trim = get("facade-trim", centerLocal, detailKey);
              const qa: Point = [a[0], eaves - 0.1, a[1]],
                qb: Point = [b[0], eaves - 0.1, b[1]];
              const ta: Point = [qa[0] + ox, eaves - 0.1, qa[2] + oz],
                tb: Point = [qb[0] + ox, eaves - 0.1, qb[2] + oz];
              const ba: Point = [ta[0], ta[1] - 0.23, ta[2]],
                bb: Point = [tb[0], tb[1] - 0.23, tb[2]];
              tri(trim, qa, ta, qb, sidewalk);
              tri(trim, ta, tb, qb, sidewalk);
              tri(trim, ba, bb, ta, sidewalk);
              tri(trim, bb, tb, ta, sidewalk);
            }
          }
          const fronting =
            retailFront &&
            ringIndex === 0 &&
            frontages.fronts(a, b, tags["addr:street"]);
          const wallBatch = fronting
            ? get("walls-retail", centerLocal, detailKey)
            : walls;
          if (theaterFront || fronting) {
            if (theaterFront) theaterFrontage = [a, b];
            const trim = theaterFront
              ? get("landmark-architecture", centerLocal)
              : get("facade-trim", centerLocal, detailKey);
            const relief = theaterFront ? michiganTheaterRelief : shopfront;
            relief(
              a,
              b,
              bottom,
              eaves,
              (p, q, r, hex) => {
                let c = modelPaint.get(hex);
                if (!c) {
                  c = new Color(hex);
                  modelPaint.set(hex, c);
                }
                tri(trim, p, q, r, c);
              },
              hash,
            );
          }
          const portico =
            landmarkPaint &&
            photo &&
            p.landmark === "Angell Hall" &&
            ringIndex === 0 &&
            isAngellPortico(a, b, outer)
              ? angellPortico(
                  a,
                  b,
                  bottom,
                  Math.min(
                    ...[0, 0.25, 0.5, 0.75, 1].map(
                      (t) =>
                        eaves +
                        profile.at([
                          a[0] + (b[0] - a[0]) * t,
                          a[1] + (b[1] - a[1]) * t,
                        ]),
                    ),
                  ),
                  landmarkPaint,
                  photo,
                )
              : undefined;
          if (!base && portico === undefined)
            entrances.match(
              ring[(i - 1 + ring.length) % ring.length],
              a,
              b,
              ring[(i + 2) % ring.length],
              eaves,
              yAt,
            );
          const split = profile.split(a, b);
          const edge = measured?.edge(a, b) ?? (split ? [a, split, b] : [a, b]);
          // Extend foundations down to the same DEM as the adjacent pavement.
          // Long walls can cross a depression between two high endpoints.
          const points =
            !base && !portico && Math.hypot(b[0] - a[0], b[1] - a[1]) > step
              ? densify(edge)
              : edge;
          let u = 0;
          for (let j = 1; j < points.length; j++) {
            const [x, z] = points[j - 1],
              [nx, nz] = points[j];
            const v = u + Math.hypot(nx - x, nz - z) / 3.1;
            const lowA =
              portico?.top ??
              (base ? bottom : Math.min(bottom - 0.7, yAt(x, z) - 1.1));
            const lowB =
              portico?.top ??
              (base ? bottom : Math.min(bottom - 0.7, yAt(nx, nz) - 1.1));
            const topA = eaves + profile.at(points[j - 1]),
              topB = eaves + profile.at(points[j]);
            const drop =
              base || portico
                ? 0
                : foundationDrop(grid, points[j - 1], points[j], lowA, lowB);
            const l: Point = [x, lowA - drop, z],
              r: Point = [nx, lowB - drop, nz],
              lt: Point = [x, topA, z],
              rt: Point = [nx, topB, nz];
            if (portico !== undefined && photo) {
              const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
              const start = Math.hypot(x - a[0], z - a[1]) / width,
                end = Math.hypot(nx - a[0], nz - a[1]) / width;
              const upperA: Point = [x, Math.min(portico.crown, topA), z],
                upperB: Point = [nx, Math.min(portico.crown, topB), nz];
              photo(l, r, upperB, upperA, "frieze", [start, 0, end, 1]);
              if (topA > portico.crown || topB > portico.crown)
                photo(upperA, upperB, rt, lt, "stone", [start, 0, end, 1]);
              continue;
            }
            const origin = bottom / floorHeight;
            tri(
              wallBatch,
              l,
              r,
              lt,
              color,
              [
                u,
                l[1] / floorHeight - origin,
                v,
                r[1] / floorHeight - origin,
                u,
                topA / floorHeight - origin,
              ],
              depth,
            );
            tri(
              wallBatch,
              r,
              rt,
              lt,
              color,
              [
                v,
                r[1] / floorHeight - origin,
                v,
                topB / floorHeight - origin,
                u,
                topA / floorHeight - origin,
              ],
              depth,
            );
            u = v;
          }
        }
      }
      colliders.push({
        sourceId: p.id,
        rings,
        bottom: base ? bottom : bottom - 5,
        top: bottom + height,
        ...(measured ? { roofField: measured.field } : {}),
      });
      if (!base) foundations.push(colliders.at(-1)!);
      buildings++;
      if (surveyedHeight !== undefined || /lidar/i.test(p.height_basis ?? ""))
        lidarHeights++;
      else if (/explicit|^OSM height$/i.test(p.height_basis ?? ""))
        mappedHeights++;
      else estimatedHeights++;
    }
    if (parkingDrawn) streetCounts.parking++;
  }
  const openings = new Map<Road, Map<number, number>>();
  const returns: XY[][] = [];
  const junctions = pavedJunctions(roads, openings, true, returns);
  const exclusion = new StreetFootprint(roads, junctions, foundations);
  for (const draw of groundStrips) draw();
  for (const [road, paint] of separators)
    for (const line of curbSections(road.points, openings.get(road)))
      for (const stripe of paint) stripe(line);
  // Render the same inferred walks used by the pedestrian graph, only where
  // an explicit sidewalk tag exists and no mapped walking path is nearby.
  for (const walk of expandSidewalks(roads, new Physics(colliders))) {
    if (walk.deckProfile || walk.layer) continue;
    ribbon(
      walk.points,
      1.8,
      (p) => yAt(...p) + 0.15,
      sidewalk,
      (p) => get("concrete", p),
      false,
      walkSurface,
    );
  }
  if (theaterFrontage) {
    const street = roads.find((road) => road.id === "osm/way/936995560");
    const apron = street?.width
      ? michiganTheaterApron(...theaterFrontage, street.points, street.width)
      : undefined;
    if (apron)
      flatPolygon(
        get("concrete", apron[0]),
        [apron],
        (at) => yAt(...at) + 0.135,
        sidewalk,
        undefined,
        plazaSurface,
      );
  }
  const renderedEntrances = entrances.emit(yAt, (a, b, c, d, hex) => {
    const batch = get("entrance", [a[0], a[2]]);
    let paint = modelPaint.get(hex);
    if (!paint) {
      paint = new Color(hex);
      modelPaint.set(hex, paint);
    }
    tri(batch, a, b, c, paint);
    tri(batch, a, c, d, paint);
  });
  const concrete = (at: XY) => get("concrete", at);
  const curbFace = outside(tri),
    walkBase = outside(drape(0.116)),
    paverBase = outside(drape(0.125));
  for (const road of curbed) {
    // A circular opening removes both sides at a T intersection. Cut only the
    // side occupied by the joining road, using the same mask as mapped walks.
    const line = densify(road.points);
    if (!/^(motorway|trunk|track|service)/.test(road.kind ?? ""))
      curbAndGutter(line, road.width!, yAt, concrete, walkSurface, curbFace);
    if (!shoppingStreets.has(road)) continue;
    const [lon, lat] = project.toGeo(...line[0]);
    if (lon < -83.75 || lon > -83.73 || lat < 42.274 || lat > 42.282) continue;
    for (const side of [-1, 1]) {
      if (
        road.sidewalk === "no" ||
        (road.sidewalk === "left" && side > 0) ||
        (road.sidewalk === "right" && side < 0)
      )
        continue;
      const edge = road.width! / 2 + 0.27;
      ribbon(
        offsetLine(line, side * (edge + 1.9)),
        3.8,
        (p) => yAt(...p) + 0.116,
        sidewalk,
        concrete,
        false,
        walkBase,
      );
      ribbon(
        offsetLine(line, side * (edge + 0.35)),
        0.66,
        (p) => yAt(...p) + 0.125,
        sidewalk,
        (at) => get("pavers", at),
        false,
        paverBase,
      );
    }
  }
  for (const road of centerPaint)
    for (const line of curbSections(road.points, openings.get(road)))
      for (const side of [-1, 1])
        ribbon(
          offsetLine(line, side * 0.115),
          0.095,
          (p) => yAt(...p) + 0.097,
          centerStripe,
          (at) => get("marking", at),
          false,
          lanePaint,
        );
  // Curve the vertical riser along the same boundary used to cut the walks.
  // For the cap, extend away from the node into the remaining sidewalk.
  for (const arc of returns) {
    const back = offsetLine(arc, -0.28);
    const at = ([x, z]: XY, h: number): Point => [x, yAt(x, z) + h, z];
    const batch = concrete(arc[0]);
    for (let i = 1; i < arc.length; i++) {
      const a = at(arc[i - 1], 0.15),
        b = at(arc[i], 0.15);
      const c = at(back[i - 1], 0.15),
        d = at(back[i], 0.15);
      const lowA = at(arc[i - 1], 0.056),
        lowB = at(arc[i], 0.056);
      curbFace(batch, a, b, lowA, sidewalk);
      curbFace(batch, b, lowB, lowA, sidewalk);
      walkSurface(batch, a, c, b, sidewalk);
      walkSurface(batch, b, c, d, sidewalk);
    }
  }
  const junctionSurface = outside(drape(0.056), true);
  for (const ring of junctions)
    flatPolygon(
      get("road", ring[0]),
      [ring],
      (at) => yAt(...at) + 0.056,
      pavement,
      0,
      junctionSurface,
    );
  if (covers.length) {
    const paved = new Set<Kind>([
      "road",
      "concrete",
      "road-concrete",
      "pavers",
      "brick-paving",
      "gravel",
      "path",
    ]);
    const surfaces = [...batches.values()]
      .filter(({ kind }) => paved.has(kind))
      .map(({ data }) => data.position);
    for (const { layer, at } of covers) {
      const point = pos(at);
      addModel(
        "manhole",
        layer,
        at,
        undefined,
        pavedContact(point, yAt(...point), surfaces),
      );
    }
  }
  let retained = 0;
  for (const tree of trees) {
    if (!exclusion.occupied(tree[0], tree[1])) trees[retained++] = tree;
  }
  trees.length = retained;
  const places = scenePlaces(features, project.toLocal, yAt, radius);
  const meshes: MeshData[] = [];
  for (const [key, { kind, data, detailKey }] of batches) {
    batches.delete(key);
    if (!data.position.length) continue;
    meshes.push({
      kind,
      ...(detailKey ? { detailKey } : {}),
      positions: new Float32Array(data.position),
      colors: new Float32Array(data.color),
      uvs: new Float32Array(data.uv),
      depth: new Float32Array(data.depth),
    });
  }
  return {
    places,
    pavementVersion: 2,
    signs: placeSigns(places, colliders, roads, yAt),
    grid,
    meshes,
    roads,
    parkingAreas,
    colliders,
    barriers,
    tripo,
    trees,
    streetCounts,
    counts: {
      buildings,
      roads: roads.length,
      trees: trees.length,
      mappedHeights,
      lidarHeights,
      estimatedHeights,
      renderedEntrances,
      pavedJunctions:
        junctions.length - returns.reduce((n, arc) => n + arc.length - 1, 0),
    },
  };
}
