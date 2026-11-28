import type { Geometry } from "geojson";
import { featureCollection, lineString, point, polygon } from "@turf/turf";
import { turnDirection } from "./chase-camera";
import { empty } from "./map-layers";
import { sample, type Journey } from "./routes";
import { offsetMeters } from "./street-camera";

const exitLabelMeters = 28;
const exitHoldMeters = 35;
const arrowExitMeters = 22;
const arrowEntryMeters = 14;

export function turnGuide(route: Journey, progress: number) {
  const pose = sample(route, progress);
  const previous =
    route.turns[pose.next < 0 ? route.turns.length - 2 : pose.next - 1];
  const lastDistance =
    previous && pose.d - route.offsets[previous.begin_shape_index];
  const passed =
    turnDirection(previous) &&
    lastDistance !== undefined &&
    lastDistance < exitHoldMeters;
  const turn = passed ? previous : route.turns[pose.next];
  const direction = turnDirection(turn);
  if (!direction || !turn) return { data: empty };

  const junction = route.offsets[turn.begin_shape_index];
  const street = turn.street_names?.find((name) => name.trim());
  const nextBoundary =
    route.offsets[
      route.turns[route.turns.indexOf(turn) + 1]?.begin_shape_index
    ];
  const end = Math.min(route.offsets.at(-1)!, nextBoundary ?? Infinity);
  const turnDistance = junction - pose.d;
  const id = `${turn.begin_shape_index}:${passed ? "exit" : "approach"}`;
  if (
    !street ||
    !Number.isFinite(junction) ||
    junction < 8 ||
    end - junction < 12
  )
    return { data: empty, direction, id, street, turnDistance, passed };

  const total = route.offsets.at(-1)!;
  const at = (meters: number) => sample(route, meters / total);
  const exit = at(Math.min(end - 1, junction + exitLabelMeters));
  const label = point(offsetMeters(exit.at, exit.bearing + 90, 5), {
    kind: "label",
    street,
  });
  if (passed)
    return {
      data: featureCollection([label]),
      direction,
      id,
      street,
      turnDistance,
      passed,
    };

  const start = Math.max(0, junction - arrowEntryMeters);
  const finish = Math.min(end - 1, junction + arrowExitMeters);
  const tip = at(finish);
  const neck = at(finish - 7);
  const left = offsetMeters(neck.at, tip.bearing - 90, 3.5);
  const right = offsetMeters(neck.at, tip.bearing + 90, 3.5);
  const between = route.points.filter(
    (_, index) =>
      route.offsets[index] > start && route.offsets[index] < finish - 7,
  );
  return {
    data: featureCollection<Geometry>([
      lineString([at(start).at, ...between, neck.at], { kind: "shaft" }),
      polygon([[tip.at, left, right, tip.at]], { kind: "tip" }),
      label,
    ]),
    direction,
    id,
    street,
    turnDistance,
    passed,
  };
}
