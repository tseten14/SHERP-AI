import type { Road } from "./geometry";
import type { XY } from "./geo";
import { fleet, type FleetClass } from "./population";

export type Lane = { count: number; width: number; outside: number };
export function laneGeometry(road: Road, reverse: boolean): Lane {
  const oneWay = !!road.oneway;
  const total = Math.max(
    1,
    road.lanes ?? (oneWay || (road.width ?? 6) < 4.5 ? 1 : 2),
  );
  const directed = reverse ? road.backwardLanes : road.forwardLanes;
  const count = Math.min(
    8,
    Math.max(1, Math.floor(directed ?? (oneWay ? total : total / 2))),
  );
  // On an asymmetric road, both directions share the same outer edges.
  // Counting from the middle moves the narrow side onto the dividing line.
  const split = !oneWay && !!road.forwardLanes && !!road.backwardLanes &&
    road.forwardLanes + road.backwardLanes === total && road.forwardLanes !== road.backwardLanes;
  const width = Math.min(split ? 3.65 : 3.2, (road.width ?? total * 3.15) / total);
  return {
    count,
    width,
    outside: oneWay || split
      ? (((split ? total : count) - 1) * width) / 2
      : total === 1
        ? 0
        : (count - 0.5) * width,
  };
}

export type TurnRule = {
  at: XY;
  to: string;
  restriction: string;
  except: string;
};
type Directed = {
  a: XY;
  b: XY;
  from: string;
  to: string;
  dx: number;
  dz: number;
  source: string;
  rules?: TurnRule[];
};
export function allowedTurn(from: Directed, to: Directed, model?: FleetClass) {
  return (from.rules ?? []).every((rule) => {
    if (Math.hypot(from.b[0] - rule.at[0], from.b[1] - rule.at[1]) > 2)
      return true;
    const exempt = rule.except.split(";");
    if (
      exempt.includes("motor_vehicle") ||
      exempt.includes("vehicle") ||
      (model === "bus" && (exempt.includes("psv") || exempt.includes("bus"))) ||
      (model === "taxi" &&
        (exempt.includes("psv") || exempt.includes("taxi"))) ||
      (model === "motorcycle" && exempt.includes("motorcycle"))
    )
      return true;
    const sameWayUTurn =
      from.source === rule.to && rule.restriction === "no_u_turn";
    const matches =
      to.source === rule.to && (!sameWayUTurn || from.from === to.to);
    return rule.restriction.startsWith("only_") ? matches : !matches;
  });
}

type Segment = Directed & {
  drive: boolean;
  length: number;
  speed: number;
  offset: number;
  level: number;
  signal: boolean;
  stop: boolean;
  yield: boolean;
  roundabout: boolean;
  turns?: string;
  lane?: Lane;
  entrance?: XY;
  exit?: XY;
};
type Vehicle = {
  id: number;
  x: number;
  z: number;
  speed: number;
  along: number;
  model?: FleetClass;
  edge: Segment;
  laneIndex?: number;
  laneGoal?: number;
  laneOffset?: number;
  nextLaneCheck?: number;
  indicator?: number;
  stall: boolean;
};
const half = (a: Vehicle) => (a.model ? fleet[a.model][0] / 2 : 2.3);

export function laneMiter(from: Directed, to: Directed, dot: number): XY {
  return [-(from.dz + to.dz) / (1 + dot), (from.dx + to.dx) / (1 + dot)];
}

/** Preserve parallel lanes across shape vertices. At junctions the ribbons meet the conflict area. */
export function joinLanes<E extends Segment>(
  edges: E[],
  outgoing: Map<string, E[]>,
  canUse: (edge: E) => boolean,
  affectedNodes?: ReadonlySet<string>,
) {
  const driveEdges = edges.filter(
    (edge) =>
      edge.drive &&
      canUse(edge) &&
      (!affectedNodes ||
        affectedNodes.has(edge.from) ||
        affectedNodes.has(edge.to)),
  );
  const incoming = new Map<string, E[]>();
  for (const e of driveEdges) {
    if (affectedNodes && !affectedNodes.has(e.to)) continue;
    const list = incoming.get(e.to);
    if (list) list.push(e);
    else incoming.set(e.to, [e]);
  }
  function joint(e: E, candidates: E[], adjacent: string, start: boolean): XY {
    // A connector unavailable to this traffic does not change the through lanes.
    const valid = candidates.filter(
      (n) => (start ? n.from : n.to) !== adjacent && canUse(n),
    );
    if (!valid.length) return [-e.dz, e.dx];
    if (valid.length !== 1) return [0, 0];
    const other = valid[0],
      dot = e.dx * other.dx + e.dz * other.dz;
    if (dot < 0.6 || Math.abs(e.offset - other.offset) > 0.4) return [0, 0];
    return laneMiter(e, other, dot);
  }
  function update(e: E) {
    if (!affectedNodes || affectedNodes.has(e.from))
      e.entrance = joint(e, incoming.get(e.from) ?? [], e.to, true);
    if (!affectedNodes || affectedNodes.has(e.to))
      e.exit = joint(e, outgoing.get(e.to) ?? [], e.from, false);
  }
  for (const edge of driveEdges) update(edge);
  if (affectedNodes) {
    // Older downloads store a second copy of each edge for routing. Use
    // the same incoming index so neither copy counts as an extra approach.
    for (const group of outgoing.values())
      for (const edge of group)
        if (edge.drive && (affectedNodes.has(edge.from) || affectedNodes.has(edge.to)) && canUse(edge))
          update(edge);
  }
}

export function positionInLane(a: Vehicle, entrance?: XY, exit?: XY, exitSpan = 7) {
  const e = a.edge,
    side = a.laneOffset ?? e.offset;
  const ne = -e.dz,
    ns = e.dx;
  let ox = ne,
    oz = ns;
  // A small connector between two junctions can be shorter than the car.
  // Interpolate its actual endpoints. Reaching full offset halfway and then
  // tapering twice could steer a truck sideways across a waiting queue.
  const start = entrance ?? e.entrance, end = exit ?? e.exit;
  if (e.length > 0 && e.length < 4 && start && end && !start[0] && !start[1]) {
    const t = Math.min(1, Math.max(0, a.along / e.length));
    a.x = e.a[0] + a.along * e.dx + side * t * end[0];
    a.z = e.a[1] + a.along * e.dz + side * t * end[1];
    return;
  }
  // Share the end position between connected edges and blend the last few metres.
  const nearStart = a.along < e.length * 0.5;
  const span = Math.min(nearStart ? 7 : exitSpan, e.length * 0.5);
  const joint = nearStart ? (entrance ?? e.entrance) : (exit ?? e.exit);
  if (joint && span > 0) {
    const t = Math.min(
      1,
      Math.max(0, (nearStart ? a.along : e.length - a.along) / span),
    );
    const w = t * t * (3 - 2 * t);
    ox = joint[0] + (ne - joint[0]) * w;
    oz = joint[1] + (ns - joint[1]) * w;
  }
  a.x = e.a[0] + a.along * e.dx + side * ox;
  a.z = e.a[1] + a.along * e.dz + side * oz;
}

/** Permit a passing manoeuvre only on a measured multi-lane approach with room ahead and behind. */
export function chooseLane(
  a: Vehicle,
  nearby: readonly Vehicle[],
  seconds: number,
) {
  const e = a.edge,
    lane = e.lane;
  if (
    !lane ||
    lane.count < 2 ||
    !a.model ||
    a.stall ||
    e.turns ||
    e.signal ||
    e.stop ||
    e.yield ||
    e.roundabout ||
    a.along < 9 ||
    e.length - a.along < Math.max(30, a.speed * 5) ||
    seconds < (a.nextLaneCheck ?? 0)
  )
    return;
  a.nextLaneCheck = seconds + 0.8 + (a.id % 5) * 0.09;
  const current = Math.min(lane.count - 1, a.laneGoal ?? 0);
  if (Math.abs((a.laneIndex ?? 0) - current) > 0.03) return;
  let slowLeader = false,
    safe = true;
  const next = current === 0 ? 1 : current - 1;
  for (const b of nearby) {
    if (a === b || !b.edge.drive || b.edge.level !== e.level) continue;
    const x = b.x - a.x,
      z = b.z - a.z,
      forward = x * e.dx + z * e.dz;
    if (Math.abs(forward) > 45 || e.dx * b.edge.dx + e.dz * b.edge.dz < 0.65)
      continue;
    const side = e.dx * z - e.dz * x;
    const gap = half(a) + half(b);
    if (
      Math.abs(side) < lane.width * 0.5 &&
      forward > gap &&
      forward < gap + 24 &&
      b.speed < e.speed * 0.7
    )
      slowLeader = true;
    if (
      Math.abs(side - (current - next) * lane.width) < lane.width * 0.64 &&
      forward > -(gap + 3 + b.speed * 1.6) &&
      forward < gap + 4 + a.speed * 1.5
    )
      safe = false;
  }
  if (safe && (current === 0 ? slowLeader && a.speed > 1.2 : !slowLeader)) {
    a.laneGoal = next;
    a.nextLaneCheck = seconds + 9;
  }
}

export function advanceLane(a: Vehicle, dt: number) {
  const lane = a.edge.lane;
  if (!lane) return;
  const goal = Math.min(lane.count - 1, a.laneGoal ?? 0),
    current = Math.min(lane.count - 1, a.laneIndex ?? 0);
  const d = goal - current;
  a.indicator = Math.abs(d) > 0.015 ? -Math.sign(d) : 0;
  a.laneGoal = goal;
  a.laneIndex = current + Math.sign(d) * Math.min(Math.abs(d), dt * 0.34);
  const idx = a.laneIndex,
    fraction = idx - Math.floor(idx);
  const smooth = Math.floor(idx) + fraction * fraction * (3 - 2 * fraction);
  a.laneOffset = lane.outside - smooth * lane.width;
}
