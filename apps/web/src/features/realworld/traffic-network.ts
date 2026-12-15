import RBush from "rbush";
import { PopulationIndex, type PopulationCandidate } from "./population-index";
import { approachSpeed, heavy, predictConflict, stoppingDistance } from "./driving-decisions";
import { approachScore, stopDwell, stopSetback } from "./route-junctions";
import { edgeDeck, roadOffset } from "./driving-surface";
import { streetActivity, type StreetUse } from "./street-activity";
import { crossesClosure } from "./traffic-advisories";
import { signalAspect, signalizedRoadNodes, trafficCell as bucket } from "./traffic-signals";
import {
  advanceLane,
  allowedTurn,
  chooseLane,
  joinLanes,
  laneGeometry,
  laneMiter,
  positionInLane,
  type Lane,
  type TurnRule,
} from "./ambient-lanes";
import {
  bodyDistanceSq,
  bodySeparation,
  type MobileObstacle,
} from "./mobility-contact";
import type { XY } from "./geo";
import type { Collider, ParkingArea, Road } from "./geometry";
import { Physics } from "./physics";
import {
  expandSidewalks,
  parkingSites,
  type ParkingSite,
  type ContextPoint,
} from "./population-sites";
import {
  activity,
  fleet,
  parkingLimit,
  peopleLimit,
  seed,
  vehicleClass,
  vehicleLimit,
  type FleetClass,
  type Population,
} from "./population";

// Ambient vehicle IDs are non-negative, including the shuttle.
const playerReservation = -1;
// The tail must clear a lane beyond the crossing before its claim expires.
const crossingClearance = 3.2;
const trafficCellId = (x: number, z: number) =>
  Math.floor(x / 40) * 65537 + Math.floor(z / 40);

type Edge = {
  crosswalkSetback?: number;
  nearBuilding?: boolean;
  use?: StreetUse;
  lane?: Lane;
  rules?: TurnRule[];
  entrance?: XY;
  exit?: XY;
  a: XY;
  b: XY;
  from: string;
  to: string;
  length: number;
  dx: number;
  dz: number;
  drive: boolean;
  crossing: boolean;
  offset: number;
  deck: number;
  deckEnd?: number;
  surfaceA?: number;
  surfaceB?: number;
  level: number;
  speed: number;
  signal: boolean;
  kind: string;
  source: string;
  aadt?: number;
  freight: number;
  priority: number;
  stop: boolean;
  yield: boolean;
  turns?: string;
  roundabout: boolean;
  sequence: string;
};

function allowsAmbientTraffic(edge: Edge) {
  // Two autonomous cars cannot reliably pass on a narrow service drive.
  // Leave these mapped connectors available to the player's route.
  return !(
    edge.kind === "service" &&
    edge.lane?.count === 1 &&
    edge.lane.width < 2.5 &&
    edge.offset > 0
  );
}

function junctionDegrees(edges: readonly Edge[], subset?: ReadonlySet<string>) {
  const degrees = new Map<string, Set<string>>();
  const addNeighbor = (node: string, neighbor: string) => {
    if (subset && !subset.has(node)) return;
    let neighbors = degrees.get(node);
    if (!neighbors) degrees.set(node, (neighbors = new Set()));
    neighbors.add(neighbor);
  };
  for (const edge of edges) {
    if (!edge.drive || !allowsAmbientTraffic(edge)) continue;
    addNeighbor(edge.from, edge.to);
    addNeighbor(edge.to, edge.from);
  }
  return degrees;
}

function needsEmergencyBrake(actor: Agent, gap: number, traction: number) {
  return actor.edge.drive && actor.speed * actor.speed >
    2 * (heavy(actor.model) ? 4.2 : 5) * traction * gap;
}

type LaneJoint = {
  normal: XY;
  corner?: { entry: XY; exit: XY; span: number };
};

type Agent = {
  clearance?: {
    x: number;
    z: number;
    y: number;
    yaw: number;
    distance: number;
    radial: boolean;
  };
  laneIndex?: number;
  laneGoal?: number;
  laneOffset?: number;
  laneEntrance?: LaneJoint;
  forkEntrance?: XY;
  walkDetour?: number;
  nextLaneCheck?: number;
  indicator?: number;
  id: number;
  edge: Edge;
  along: number;
  distance: number;
  acceleration: number;
  turnRate: number;
  speed: number;
  x: number;
  z: number;
  yaw: number;
  kind: "car" | "van" | "pedestrian";
  parked: boolean;
  stall: boolean;
  model?: FleetClass;
  priorX: number;
  priorZ: number;
  priorYaw: number;
  destination?: string;
  planned?: { from: Edge; to: Edge | undefined };
  walk?: { path: Edge[]; index: number; dwell: number };
  crossingCommitted?: boolean;
  endedAt?: number;
  blockedSince?: number;
  blockedById?: number;
  backingMetres?: number;
  egoBlockedSince?: number;
  egoContactAt?: number;
  conflictSince?: number;
  previousApproach?: Edge;
  walkBlocked?: { by: number; since: number };
  givingWay?: { x: number; z: number; until: number; target: number; independentOfPlayer?: boolean };
  yieldingToEgo?: { along: number; retryAt: number };
  stopSeconds?: number;
  stopServed?: Edge;
  shuttle?: { path: Edge[]; index: number; dwell: number };
};
type Signal = ContextPoint;
export type TrafficDensity = 0 | 1 | 2;

export function canRecycleEndedActor(
  actor: Pick<Agent, "stall" | "endedAt" | "shuttle" | "x" | "z">,
  elapsed: number,
  ego?: MobileObstacle,
) {
  return (
    !actor.stall &&
    actor.endedAt !== undefined &&
    elapsed - actor.endedAt > (actor.shuttle ? 8 : 3) &&
    (!ego || Math.hypot(actor.x - ego.x, actor.z - ego.z) > 32)
  );
}

export type TrafficLayout = {
  edges: Edge[];
  outgoing: Map<string, Edge[]>;
  shuttlePath: Edge[];
  sites: ParkingSite[];
  goals: Map<string, string>;
  junctions: Set<string>;
  matchedRoads: number;
  trafficLightsBound?: true;
  crossingSignalsBound?: true;
};

const key = (p: XY, drive: boolean, level: number) =>
  [Math.round(p[0] * 10), Math.round(p[1] * 10), drive, level].join("/");
export { signalAspect };

export class TrafficNetwork {
  readonly actors: Agent[] = [];
  readonly edges: Edge[] = [];
  private outgoing = new Map<string, Edge[]>();
  private elapsed = 0;
  traction = 1;
  hazards: readonly MobileObstacle[] = [];

  private stopForLight(actor: Agent) {
    const e = actor.edge;
    if (!e.signal) return false;
    const aspect = signalAspect(this.elapsed, e.dx, e.dz);
    if (aspect !== "amber") return aspect === "red";
    const gap = e.length - actor.along - this.halfLength(actor) - (e.crosswalkSetback ?? stopSetback);
    return actor.speed < 0.1 ||
      gap >= stoppingDistance(actor.speed, (heavy(actor.model) ? 2.4 : 3.5) * this.traction);
  }
  private carry = 0;
  private density: TrafficDensity = 0;
  private nextId = 0;
  private readonly shuttlePath: Edge[];
  private readonly sites: ParkingSite[];
  private goals = new Map<string, string>();
  private limits = { cars: 0, walkers: 0, parked: 0 };
  private signature = "";
  private hour = 12;
  private junctions = new Set<string>();
  private footwayWidths = new Map<string, number>();
  private unsignalizedTJunctions = new Set<string>();
  private shortJunctionApproaches = new Map<string, Set<string>>();
  private reservations = new Map<
    string,
    { id: number; until: number; crossing?: XY }
  >();
  private matchedRoads = 0;
  private readonly structures?: Physics;
  private playbackSpace?: Physics;
  private populationIndex?: PopulationIndex;
  private arrivals: PopulationCandidate[] = [];
  private arrivalCursor = 0;
  private populationUpdate = 0;
  private focus?: { x: number; z: number; radius: number };
  constructor(
    roads: Road[],
    signals: Signal[],
    areas: ParkingArea[] = [],
    colliders: Collider[] = [],
    private readonly ground: (x: number, z: number) => number = () => 0,
    layout?: TrafficLayout,
  ) {
    const physics = new Physics(colliders);
    this.structures = colliders.length ? physics : undefined;
    for (const road of roads)
      if (!road.drive && road.id && road.width !== undefined)
        this.footwayWidths.set(road.id, road.width);
    if (layout) {
      this.edges = layout.edges;
      this.outgoing = layout.outgoing;
      this.shuttlePath = layout.shuttlePath;
      this.sites = layout.sites;
      this.goals = layout.goals;
      this.junctions = layout.junctions;
      this.matchedRoads = layout.matchedRoads;
      if (!layout.trafficLightsBound) this.bindTrafficLights(signals, true);
      if (!layout.crossingSignalsBound) this.bindCrossingSignals(roads);
      // Existing downloads can have lane joints built from the full road graph.
      // Refresh only junctions that include a connector this traffic cannot use.
      const affectedNodes = new Set<string>();
      for (const edge of this.edges) {
        if (!edge.drive || allowsAmbientTraffic(edge)) continue;
        affectedNodes.add(edge.from);
        affectedNodes.add(edge.to);
      }
      const degrees = junctionDegrees(this.edges, this.junctions);
      if (affectedNodes.size) {
        joinLanes(this.edges, this.outgoing, allowsAmbientTraffic, affectedNodes);
        this.junctions = new Set(this.junctions);
        for (const node of affectedNodes)
          if ((degrees.get(node)?.size ?? 0) < 3) this.junctions.delete(node);
      }
      this.indexJunctionApproaches(degrees);
      return;
    }
    this.sites = parkingSites(areas, roads, physics);
    roads = [...roads, ...expandSidewalks(roads, physics)];
    const controls = new Map<string, Signal[]>();
    for (const signal of signals) {
      if (
        !/traffic[_ ]signals?|traffic light|^stop(?: sign)?$|give.way|yield/i.test(
          signal.category,
        )
      )
        continue;
      const id = bucket(signal.x, signal.z);
      if (!controls.has(id)) controls.set(id, []);
      controls.get(id)!.push(signal);
    }
    function controlAt(x: number, z: number) {
      let nearest: Signal | undefined,
        best = 8;
      for (const i of [-16, 0, 16])
        for (const j of [-16, 0, 16]) {
          for (const s of controls.get(bucket(x + i, z + j)) ?? []) {
            const distance = Math.hypot(s.x - x, s.z - z);
            if (distance < best) {
              best = distance;
              nearest = s;
            }
          }
        }
      return nearest?.category ?? "";
    }
    const activityAt = streetActivity(signals);
    const contexts = new Map<string, StreetUse | undefined>();
    const seen = new Set<string>();
    for (const road of roads) {
      if (road.ambientClosed) continue;
      if (
        !road.drive &&
        !/footway|sidewalk|pedestrian|crossing|path/.test(road.kind ?? "")
      )
        continue;
      const crossingSignal =
        road.kind === "crossing" &&
        (road.crossingSignal ?? road.points.some((point) =>
          /signal|traffic light/i.test(controlAt(...point)),
        ));
      for (let i = 1; i < road.points.length; i++) {
        for (const reverse of [false, true]) {
          if (road.drive && road.oneway === (reverse ? 1 : -1)) continue;
          const a = road.points[reverse ? i : i - 1],
            b = road.points[reverse ? i - 1 : i];
          if (road.drive && crossesClosure(a, b, road.closure)) continue;
          // At the surveyed span ends the surface meets the mapped approach.
          // Interior crossings continue to use separate connectivity levels.
          const levelAt = (j: number) =>
            road.deckProfile &&
            (j === 0 || j === road.points.length - 1) &&
            Math.abs(roadOffset(road, j)) < 0.45
              ? 0
              : (road.layer ?? 0);
          const from = key(a, road.drive, levelAt(reverse ? i : i - 1)),
            to = key(b, road.drive, levelAt(reverse ? i - 1 : i));

          const id = from + "|" + to,
            length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (length < 0.25 || seen.has(id)) continue;
          seen.add(id);
          const dx = (b[0] - a[0]) / length,
            dz = (b[1] - a[1]) / length;
          const control = controlAt(...b),
            kind = road.kind ?? "";
          const major = /motorway|trunk|primary|secondary/.test(kind);
          const lane = road.drive ? laneGeometry(road, reverse) : undefined;
          const cell =
            Math.round((a[0] + b[0]) / 80) +
            "/" +
            Math.round((a[1] + b[1]) / 80);
          if (!contexts.has(cell))
            contexts.set(
              cell,
              activityAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2),
            );
          const edge: Edge = {
            use: contexts.get(cell),
            a,
            b,
            from,
            to,
            length,
            dx,
            dz,
            drive: road.drive,
            crossing: road.kind === "crossing",
            offset: lane?.outside ?? 0,
            lane,
            rules: road.rules,
            deck: roadOffset(road, reverse ? i : i - 1),
            deckEnd: roadOffset(road, reverse ? i - 1 : i),
            level: road.layer ?? 0,
            kind,
            sequence: (road.id ?? id) + "/" + (i - 1) + "/" + Number(reverse),
            source: road.id ?? "",
            aadt: road.aadt,
            freight:
              road.aadt != null && road.commercial != null
                ? Math.min(
                    0.5,
                    Math.max(0, road.commercial / Math.max(1, road.aadt)),
                  )
                : major
                  ? 0.09
                  : 0.018,
            priority: /motorway|trunk/.test(kind)
              ? 4
              : /primary/.test(kind)
                ? 3
                : /secondary|tertiary/.test(kind)
                  ? 2
                  : 1,
            signal: (road.layer ?? 0) === 0 && crossingSignal,
            stop: road.drive && /^stop(?: sign)?$/i.test(control),
            yield: road.drive && /give.way|yield/i.test(control),
            roundabout: !!road.roundabout,
            turns:
              road.oneway && (reverse ? i === 1 : i === road.points.length - 1)
                ? road.turns
                : undefined,
            speed: road.drive
              ? (road.speedLimit ??
                (/motorway|trunk/.test(kind)
                  ? 21
                  : major
                    ? 11.2
                    : /service|living_street/.test(kind)
                      ? 4.5
                      : 8.5))
              : 1.3,
          };
          if (road.deckProfile) {
            edge.surfaceA = this.ground(...a) + edge.deck;
            edge.surfaceB = this.ground(...b) + (edge.deckEnd ?? edge.deck);
          }
          if (edge.deck === edge.deckEnd) delete edge.deckEnd;
          if (this.structures) {
            const x = (a[0] + b[0]) / 2,
              z = (a[1] + b[1]) / 2;
            // One spatial query rejects distant buildings for the lifetime of this edge.
            edge.nearBuilding = physics.blocked(
              x,
              z,
              -Infinity,
              Infinity,
              length / 2 + Math.abs(edge.offset) + 10,
            );
            if (edge.nearBuilding) {
              const availableLanes = edge.lane?.count ?? 1;
              let passable = false;
              for (let l = 0; l < availableLanes && !passable; l++) {
                const off = edge.offset - l * (edge.lane?.width ?? 0);
                const px = x - dz * off,
                  pz = z + dx * off,
                  floor =
                    this.ground(px, pz) +
                    edgeDeck(edge, px, pz, this.ground) +
                    0.12;
                if (
                  !physics.blocked(
                    px,
                    pz,
                    floor,
                    floor + (edge.drive ? 1.2 : 1.7),
                    edge.drive ? 0.41 : 0.25,
                  )
                )
                  passable = true;
              }
              if (!passable) continue;
            }
          }
          this.edges.push(edge);
          if (!this.outgoing.has(from)) this.outgoing.set(from, []);
          this.outgoing.get(from)!.push(edge);
        }
      }
    }
    joinLanes(this.edges, this.outgoing, allowsAmbientTraffic);
    const walkNodes = new Map<string, Edge[]>();
    for (const e of this.edges.filter((e) => !e.drive)) {
      const b = bucket(...e.a);
      if (!walkNodes.has(b)) walkNodes.set(b, []);
      walkNodes.get(b)!.push(e);
    }
    for (const obj of signals) {
      if (
        !/entrance|bus.stop|station|shop|retail|school|university|cafe|restaurant|office|hospital|library|parking|college|supermarket|playground/.test(
          obj.category.toLowerCase(),
        )
      )
        continue;
      let closest: Edge | undefined,
        best = 30;
      for (let i = -32; i <= 32; i += 16)
        for (let j = -32; j <= 32; j += 16)
          for (const e of walkNodes.get(bucket(obj.x + i, obj.z + j)) ?? []) {
            const d = Math.hypot(obj.x - e.a[0], obj.z - e.a[1]);
            if (d < best) {
              best = d;
              closest = e;
            }
          }
      if (closest) this.goals.set(closest.from, obj.category);
    }
    const degrees = junctionDegrees(this.edges);
    for (const [node, neighbors] of degrees)
      if (neighbors.size >= 3) this.junctions.add(node);
    this.bindTrafficLights(signals);
    this.indexJunctionApproaches(degrees);
    this.matchedRoads = new Set(
      this.edges.filter((e) => e.drive && e.aadt != null).map((e) => e.source),
    ).size;
    this.shuttlePath = this.planShuttle(signals);
  }

  private bindTrafficLights(signals: readonly Signal[], legacyLayout = false) {
    const controlled = signalizedRoadNodes(signals, this.edges, allowsAmbientTraffic);
    if (!controlled) return;
    const apply = (edge: Edge) => {
      if (edge.drive) edge.signal = edge.level === 0 && controlled.has(edge.to);
    };
    this.edges.forEach(apply);
    if (legacyLayout) {
      // The archived JSON can contain distinct copies of the same road edge.
      for (const edges of this.outgoing.values()) edges.forEach(apply);
      this.shuttlePath.forEach(apply);
    }
  }

  private bindCrossingSignals(roads: readonly Road[]) {
    const crossingSignals = new Map<string, boolean>();
    for (const road of roads)
      if (road.id && road.kind === "crossing" && road.crossingSignal !== undefined)
        crossingSignals.set(road.id, road.crossingSignal);
    if (!crossingSignals.size) return;
    const apply = (edge: Edge) => {
      if (!edge.crossing || edge.level !== 0) return;
      const signal = crossingSignals.get(edge.source);
      if (signal !== undefined) edge.signal = signal;
    };
    this.edges.forEach(apply);
    for (const edges of this.outgoing.values()) edges.forEach(apply);
  }

  /** A fixed four-metre setback can put a waiting car right across a
   * crosswalk. Project near-side crossings onto the approaching lane once,
   * including on older saved layouts that duplicate edge objects. */
  private bindStopLines() {
    const walks = this.edges.filter(e => e.crossing && e.level === 0).map(e => ({
      e, minX: Math.min(e.a[0], e.b[0]), minY: Math.min(e.a[1], e.b[1]),
      maxX: Math.max(e.a[0], e.b[0]), maxY: Math.max(e.a[1], e.b[1]),
    }));
    if (!walks.length) return;
    const index = new RBush<(typeof walks)[number]>().load(walks);
    const bind = (e: Edge) => {
      if (!e.drive || !e.signal || e.level !== 0 || e.crosswalkSetback) return;
      const x = e.b[0] - e.dz * e.offset, z = e.b[1] + e.dx * e.offset;
      for (const { e: w } of index.search({ minX: x - 12, minY: z - 12, maxX: x + 12, maxY: z + 12 })) {
        const cross = e.dx * w.dz - e.dz * w.dx;
        if (Math.abs(cross) < 0.55) continue;
        const dx = x - w.a[0], dz = z - w.a[1];
        const along = (dx * w.dz - dz * w.dx) / cross;
        const across = (e.dx * dz - e.dz * dx) / cross;
        if (along <= 0 || along > 12 || across < 0 || across > w.length) continue;
        const width = this.footwayWidths.get(w.source) ?? 2.6;
        const offset = along + 0.3 + width / (2 * Math.abs(cross));
        if (offset > (e.crosswalkSetback ?? stopSetback)) e.crosswalkSetback = offset;
      }
    };
    this.edges.forEach(bind);
    for (const group of this.outgoing.values()) group.forEach(bind);
  }

  private indexJunctionApproaches(degrees: ReadonlyMap<string, ReadonlySet<string>>) {
    this.bindStopLines();
    for (const node of this.junctions)
      if (degrees.get(node)?.size === 3) this.unsignalizedTJunctions.add(node);
    for (const edge of this.edges) {
      if (edge.drive && edge.signal)
        this.unsignalizedTJunctions.delete(edge.to);
      if (
        !edge.drive ||
        edge.length >= 8 ||
        !this.junctions.has(edge.to) ||
        this.junctions.has(edge.from) ||
        !allowsAmbientTraffic(edge)
      )
        continue;
      let destinations = this.shortJunctionApproaches.get(edge.from);
      if (!destinations)
        this.shortJunctionApproaches.set(edge.from, (destinations = new Set()));
      destinations.add(edge.to);
    }
  }

  private isShortJunctionApproach(edge: Edge) {
    return this.shortJunctionApproaches.get(edge.from)?.has(edge.to);
  }

  private junctionLaneJoint(from: Edge, to: Edge, entrance?: LaneJoint): LaneJoint | undefined {
    if (
      from.to !== to.from ||
      from.level !== to.level ||
      from.offset < 1 ||
      Math.abs(from.offset - to.offset) > 0.2 ||
      from.lane?.count !== to.lane?.count
    )
      return;
    const alignment = from.dx * to.dx + from.dz * to.dz;
    // Bound the miter at sharp bends and keep U-turns on the regular taper.
    // Through lanes do not merge into a single centre point at a crossroads.
    // Keep the existing taper on incompatible forks and sharp turns.
    // At a shallow merge, tapering a short feeder to the centre first
    // puts the van directly in the opposing queue on the receiving road.
    const shallowMerge = alignment >= 0.72 && from.length >= 4 && from.length < 8 &&
      to.length >= 4 && from.lane?.count === 1 && !from.signal && !from.stop;
    // A turn through the node centre swings the nose into a waiting
    // opposing lane. Fit the curve to both edges, including short exits.
    const span = Math.min(5, from.length / 2, to.length / 2);
    const right = from.dx * to.dz - from.dz * to.dx;
    const rightCorner = from.lane?.count === 1 && span >= 3 && right > 0.72 &&
      this.junctions.has(from.to) && !from.signal;
    if (alignment < -0.2 ||
        (alignment < 0.95 && !shallowMerge && !rightCorner && !this.unsignalizedTJunctions.has(from.to))) return;
    const normal = laneMiter(from, to, alignment);
    // After a turn into a short median, reaching the full lane offset
    // within two metres would point a truck's nose into the stopped queue.
    // Share a partial offset with the exit lane and finish the shift there.
    const start = entrance?.normal ?? from.entrance;
    if (from.length < 4 && start && !start[0] && !start[1] && alignment > 0.95 &&
        this.junctions.has(from.from) && this.junctions.has(from.to)) {
      const fraction = from.length / 6;
      return { normal: [normal[0] * fraction, normal[1] * fraction] };
    }
    if (rightCorner || (from.stop && from.lane?.count === 1 && span >= 4 && right > 0.5)) {
      // Offsets are relative to the junction so they survive a world rebase.
      return { normal, corner: {
        entry: [-span * from.dx - from.dz * from.offset, -span * from.dz + from.dx * from.offset],
        exit: [span * to.dx - to.dz * to.offset, span * to.dz + to.dx * to.offset],
        span,
      } };
    }
    return { normal };
  }

  private pairedExit(edge: Edge, connector: Edge | undefined, half: number): connector is Edge {
    return !!connector && !connector.stop && !connector.signal &&
      connector.length < stopSetback + Math.max(fleet.truck[0], 2 * half) + crossingClearance &&
      this.junctions.has(edge.to) && this.junctions.has(connector.to);
  }

  /** A queued exit must fit the whole car beyond the crossing before we enter. */
  private exitOccupied(actor: Agent, nearby: readonly Agent[]) {
    const edge = actor.edge;
    const next = actor.planned?.from === edge ? actor.planned.to : undefined;
    if (!next) return false;
    const required = stopSetback + 2 * this.halfLength(actor) + 1.1;
    return nearby.some((other) => {
      if (other === actor || !other.edge.drive || other.speed > 0.5 ||
          other.edge.level !== next.level ||
          next.dx * other.edge.dx + next.dz * other.edge.dz < 0.85) return false;
      const x = other.x - edge.b[0], z = other.z - edge.b[1];
      const along = x * next.dx + z * next.dz;
      return along > 0 && along < required + this.halfLength(other) &&
        Math.abs(z * next.dx - x * next.dz - next.offset) < 2.15;
    });
  }

  private waitingLeftTurns() {
    const through = new Map<string, Agent[]>();
    const left: Agent[] = [];
    for (const actor of this.actors) {
      const edge = actor.edge;
      if (actor.parked || !this.unsignalizedTJunctions.has(edge.to)) continue;
      const next = actor.planned?.from === edge ? actor.planned.to : undefined;
      if (!next) continue;
      if (edge.dx * next.dz - edge.dz * next.dx < -0.45) {
        left.push(actor);
      } else if (
        edge.dx * next.dx + edge.dz * next.dz > 0.9 &&
        edge.length - actor.along < 8
      ) {
        const contenders = through.get(edge.to);
        if (contenders) contenders.push(actor);
        else through.set(edge.to, [actor]);
      }
    }
    if (!left.length || !through.size) return;
    return new Set(left.filter(({ edge, stopSeconds }) =>
      through.get(edge.to)?.some(({ edge: other, stopSeconds: waited, along }) =>
        edge.dx * other.dx + edge.dz * other.dz < -0.9 &&
        (!edge.stop || !other.stop || other.length - along < stopSetback ||
          (stopSeconds ?? 0) <= (waited ?? 0) + 0.1)),
    ));
  }

  layout(): TrafficLayout {
    return {
      edges: this.edges,
      outgoing: this.outgoing,
      shuttlePath: this.shuttlePath,
      sites: this.sites,
      goals: this.goals,
      junctions: this.junctions,
      matchedRoads: this.matchedRoads,
      trafficLightsBound: true,
      crossingSignalsBound: true,
    };
  }

  // A scenario shuttle connects two mapped bus stops via directed road edges.
  // The service pattern and dwell time are synthetic, independent of GTFS schedules.
  private planShuttle(objects: Signal[]) {
    const origins = new Set<string>();
    const stops = objects
      .filter((o) => /^bus[ _]stop$/.test(o.category))
      .slice(0, 64);
    if (stops.length < 2) return [];
    for (const stop of stops) {
      let nearest: Edge | undefined,
        distance = 28;
      for (const e of this.edges) {
        if (!e.drive || !allowsAmbientTraffic(e)) continue;
        const d = Math.hypot(e.a[0] - stop.x, e.a[1] - stop.z);
        if (d < distance) {
          distance = d;
          nearest = e;
        }
      }
      if (nearest) origins.add(nearest.from);
    }
    for (const origin of Array.from(origins).slice(0, 8)) {
      const start = this.outgoing.get(origin)?.[0]?.a;
      if (!start) continue;
      const previous = new Map<string, Edge>();
      const queue = [origin];
      for (let i = 0; i < queue.length; i++) {
        for (const edge of this.outgoing.get(queue[i]) ?? []) {
          const approach = previous.get(queue[i]);
          if (
            edge.to === origin ||
            previous.has(edge.to) ||
            !allowsAmbientTraffic(edge) ||
            (approach && !allowedTurn(approach, edge, "bus"))
          )
            continue;
          previous.set(edge.to, edge);
          queue.push(edge.to);
          if (
            origins.has(edge.to) &&
            Math.hypot(edge.b[0] - start[0], edge.b[1] - start[1]) >= 75
          ) {
            const path: Edge[] = [edge];
            while (path[0].from !== origin)
              path.unshift(previous.get(path[0].from)!);
            return path;
          }
        }
      }
    }
    return [];
  }
  get seconds() {
    return this.elapsed;
  }
  setSeconds(seconds: number) {
    if (!Number.isFinite(seconds)) return;
    this.elapsed = Math.max(0, seconds);
    this.carry = 0;
    this.populationUpdate = this.elapsed;
    this.reservations.clear();
  }
  setDensity(density: TrafficDensity) {
    if (density === this.density && !this.signature) return;
    this.signature = "";
    this.focus = undefined;
    this.density = density;
    this.limits = { cars: density * 14, walkers: density * 10, parked: 0 };
    this.actors.length = 0;
    this.neighborhoodCache = undefined;
    this.reservations.clear();
    const used = new Set<string>();
    if (density && this.shuttlePath.length) {
      const first = this.shuttlePath[0];
      this.actors.push({
        id: 0,
        kind: "van",
        model: "bus",
        stall: false,
        priorX: first.a[0],
        priorZ: first.a[1],
        priorYaw: Math.atan2(first.dx, -first.dz),
        edge: first,
        along: 0,
        distance: 0,
        acceleration: 0,
        turnRate: 0,
        speed: 0,
        x: first.a[0],
        z: first.a[1],
        yaw: Math.atan2(first.dx, -first.dz),
        parked: false,
        shuttle: { path: this.shuttlePath, index: 0, dwell: 6 },
      });
      if (this.bodyFits(this.actors[0]))
        used.add([first.from, first.to].sort().join("|"));
      else this.actors.pop();
    }
    for (const drive of [true, false]) {
      const count = density * (drive ? 14 : 10);
      let seeded = drive ? this.actors.length : 0;
      const eligible = this.edges.filter(
        (e) =>
          e.drive === drive && e.length > (drive ? 14 : 4) && allowsAmbientTraffic(e),
      );
      // Deterministic shuffle visits every candidate once, including sparse rural graphs.
      let seed = 7321;
      for (let i = eligible.length - 1; i > 0; i--) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const j = seed % (i + 1);
        [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
      }
      for (const e of eligible) {
        if (seeded === count) break;
        const k = [e.from, e.to].sort().join("|");
        if (used.has(k)) continue;
        const along = e.length * 0.4;
        const x = e.a[0] + e.dx * along,
          z = e.a[1] + e.dz * along;
        if (
          this.actors.some(
            (a) => Math.hypot(a.x - x, a.z - z) < (drive ? 9 : 2),
          )
        )
          continue;
        used.add(k);
        const id = this.actors.length;
        const actor: Agent = {
          id,
          edge: e,
          stall: false,
          priorX: x,
          priorZ: z,
          priorYaw: Math.atan2(e.dx, -e.dz),
          model: drive ? "sedan" : undefined,
          along,
          distance: 0,
          acceleration: 0,
          turnRate: 0,
          speed: 0,
          x,
          z,
          yaw: Math.atan2(e.dx, -e.dz),
          kind: drive ? (id % 5 === 2 ? "van" : "car") : "pedestrian",
          parked: false,
        };
        this.position(actor);
        actor.priorX = actor.x;
        actor.priorZ = actor.z;
        if (!this.bodyFits(actor)) continue;
        this.actors.push(actor);
        seeded++;
      }
    }
  }
  /** Regional demand seeds a repeatable scenario. AADT weights the share of vehicles
   * using each mapped section; it never supplies live occupancy or a measured speed. */
  setPopulation(
    config: Population,
    hour: number,
    focusX = 0,
    focusZ = 0,
    ego?: MobileObstacle,
  ) {
    const radius = Math.max(0, config.radius);
    this.focus = { x: focusX, z: focusZ, radius };
    const time = activity(hour, config.day);
    this.hour = hour;
    // Refresh only when the density regime, controls or geographic focus change.
    const cell = Math.max(45, radius * 0.2);
    const signature = [
      config.enabled,
      config.vehicles,
      config.pedestrians,
      config.parking,
      radius,
      config.maxVehicles,
      config.maxPeople,
      config.day,
      time.drive,
      time.walk,
      Math.floor(focusX / cell),
      Math.floor(focusZ / cell),
    ].join("/");
    if (signature === this.signature) return;
    this.signature = signature;
    this.density = config.enabled ? 1 : 0;
    if (!config.enabled) {
      this.actors.length = 0;
      this.neighborhoodCache = undefined;
      this.limits = { cars: 0, walkers: 0, parked: 0 };
      this.reservations.clear();
      this.arrivals = [];
      return;
    }
    const index = (this.populationIndex ??= new PopulationIndex(
      this.edges,
      this.sites,
      allowsAmbientTraffic,
    ));
    const { edges, sites } = index.nearby(focusX, focusZ, radius);
    const candidates: PopulationCandidate[] = [];
    let drivableMetres = 0,
      walkMetres = 0;
    for (const id of edges) {
      const e = this.edges[id];
      const length = e.length;
      const dx = focusX - e.a[0],
        dz = focusZ - e.a[1],
        t = Math.min(length, Math.max(0, dx * e.dx + dz * e.dz));
      const d = Math.hypot(
        e.a[0] + e.dx * t - focusX,
        e.a[1] + e.dz * t - focusZ,
      );
      if (d > radius) continue;
      const footDemand =
        e.use === "industrial"
          ? 0.45
          : e.use === "campus" || e.use === "commercial"
            ? 1.5
            : e.use === "park"
              ? 1.15
              : 1;
      const volume = e.aadt
        ? Math.max(0.55, Math.min(4, Math.sqrt(e.aadt / 4500)))
        : [0, 0.65, 1.25, 2, 2.8][e.priority];
      if (e.drive) drivableMetres += Math.min(length, 2 * radius) * volume;
      else
        walkMetres +=
          Math.min(length, 2 * radius) *
          footDemand *
          (this.goals.has(e.to) ? 1.6 : 1);
      // Seed on the feeder, where a new vehicle can still respect the setback.
      if (this.isShortJunctionApproach(e)) continue;
      const demand = e.drive ? volume : footDemand * (this.goals.has(e.to) ? 2 : 1);
      index.addSlots(id, focusX, focusZ, radius, demand, candidates);
    }
    const vcap = Math.min(
      vehicleLimit,
      Math.max(0, Math.floor(config.maxVehicles)),
    );
    const parked = Math.min(
      vcap,
      parkingLimit,
      sites.length,
      Math.round(
        config.parking * time.park * Math.min(22, sites.length * 0.44),
      ),
    );
    const cars = Math.max(
      0,
      Math.min(
        vcap - parked,
        Math.round(
          config.vehicles * time.drive * Math.min(60, drivableMetres / 115),
        ),
      ),
    );
    const walkers = Math.max(
      0,
      Math.min(
        peopleLimit,
        Math.floor(config.maxPeople),
        Math.round(
          config.pedestrians * time.walk * Math.min(60, walkMetres / 115),
        ),
      ),
    );
    this.limits = { cars, walkers, parked };
    let vehicles = 0,
      people = 0,
      occupied = 0;
    for (let i = 0; i < this.actors.length;) {
      const a = this.actors[i];
      const admit =
        Math.hypot(a.x - focusX, a.z - focusZ) <= radius * 1.1 &&
        (a.stall
          ? occupied < parked
          : a.edge.drive
            ? vehicles < cars
            : people < walkers);
      if (!admit) {
        this.actors.splice(i, 1);
        continue;
      }
      if (a.stall) occupied++;
      else if (a.edge.drive) vehicles++;
      else people++;
      i++;
    }
    this.nextId = Math.max(this.nextId, ...this.actors.map((a) => a.id + 1), 0);
    if (
      cars > vehicles &&
      this.shuttlePath.length &&
      !this.actors.some((a) => a.shuttle)
    ) {
      const e = this.shuttlePath[0];
      if (
        Math.hypot(e.a[0] - focusX, e.a[1] - focusZ) <= radius &&
        this.spaceFree(...e.a, 8, e.deck)
      ) {
        const bus = this.createActor(e, 0, "bus");
        bus.shuttle = { path: this.shuttlePath, index: 0, dwell: 6 };
        bus.destination = "mapped bus stop";
        if (this.bodyFits(bus) && !this.overlapsEgo(bus, ego)) {
          this.actors.push(bus);
          vehicles++;
        }
      }
    }
    candidates.sort((a, b) => a.score - b.score);
    this.arrivals = candidates.filter(
      (c) =>
        !c.edge.drive ||
        (this.outgoing.get(c.edge.to) ?? []).some(
          (next) => next.to !== c.edge.from && allowsAmbientTraffic(next),
        ),
    );
    // In a fresh scene reserve some of the budget for the streets and paths at the
    // point of interest. Keep the remainder distributed across the larger window.
    const local = candidates.filter(
      (c) => c.distance < (c.edge.drive ? 105 : 66),
    );
    const ranked =
      this.actors.length <= 1 ? [...local, ...candidates] : candidates;
    for (let i = 0; i < ranked.length; i++) {
      const c = ranked[i],
        e = c.edge;
      if (
        ranked !== candidates &&
        i < local.length &&
        (e.drive
          ? vehicles >= Math.ceil(cars * 0.46)
          : people >= Math.ceil(walkers * 0.44))
      )
        continue;
      if (e.drive ? vehicles >= cars : people >= walkers) continue;
      const model = e.drive
        ? vehicleClass(
            e.kind,
            e.freight,
            seed(e.sequence + "/" + c.slot + "f"),
            e.priority < 4,
            e.use,
          )
        : undefined;
      // Articulated vehicles require a sufficiently long segment outside local service approaches.
      const fit = model === "semi" && e.length < 26 ? "truck" : model;
      if (fit && this.insideJunction(e, c.along, fit)) continue;
      const actor = this.createActor(e, c.along, fit);
      if (
        !this.spaceFree(
          actor.x,
          actor.z,
          fit ? fleet[fit][0] * 0.5 + 3 : 0.95,
          edgeDeck(e, actor.x, actor.z, this.ground),
        )
      )
        continue;
      if (!e.drive) {
        this.assignWalk(actor);
        actor.crossingCommitted = e.crossing && c.along > 1;
      }
      if (
        !e.signal &&
        !e.stop &&
        !e.crossing &&
        !this.junctions.has(e.to) &&
        e.length - c.along > 16
      )
        actor.speed = e.drive ? Math.min(5, e.speed * 0.45) : 0.75;
      if (!this.bodyFits(actor) || this.overlapsEgo(actor, ego)) continue;
      this.actors.push(actor);
      if (e.drive) vehicles++;
      else people++;
      if (vehicles === cars && people === walkers) break;
    }
    for (const site of sites) {
      if (occupied >= parked) break;
      if (
        this.actors.some((a) => a.stall && a.edge.sequence === site.id) ||
        !this.spaceFree(site.x, site.z, 3.6, site.deck)
      )
        continue;
      const a: XY = [site.x, site.z],
        b: XY = [site.x + site.dx, site.z + site.dz];
      const e: Edge = {
        a,
        b,
        from: site.id,
        to: site.id,
        length: 1,
        dx: site.dx,
        dz: site.dz,
        drive: true,
        crossing: false,
        offset: 0,
        deck: site.deck,
        level: 0,
        speed: 0,
        signal: false,
        stop: false,
        yield: false,
        kind: "parking",
        source: site.source,
        freight: 0,
        priority: 0,
        roundabout: false,
        sequence: site.id,
      };
      const draw = seed(site.id + "p"),
        model =
          draw < 0.16
            ? "electric"
            : draw < 0.36
              ? "hatchback"
              : draw < 0.62
                ? "suv"
                : "sedan";
      const actor = this.createActor(e, 0, model);
      actor.parked = true;
      actor.stall = true;
      actor.destination = site.source;
      if (!this.bodyFits(actor) || this.overlapsEgo(actor, ego)) continue;
      this.actors.push(actor);
      occupied++;
    }
  }

  private spaceFree(x: number, z: number, clearance: number, deck: number) {
    return !this.actors.some(
      (a) =>
        Math.abs(edgeDeck(a.edge, a.x, a.z, this.ground) - deck) < 2 &&
        Math.hypot(a.x - x, a.z - z) <
          clearance + (a.model ? fleet[a.model][0] * 0.5 : 0.35),
    );
  }
  // Fresh trips have no crossing reservation. Keep their entire body clear
  // of the box in both directions, including when repopulating after a seek.
  private insideJunction(edge: Edge, along: number, model: FleetClass) {
    const setback = stopSetback + fleet[model][0] / 2;
    return (along < setback && this.junctions.has(edge.from)) ||
      (edge.length - along < setback && this.junctions.has(edge.to));
  }

  private createActor(e: Edge, along: number, model?: FleetClass): Agent {
    const id = this.nextId++,
      yaw = Math.atan2(e.dx, -e.dz);
    const actor: Agent = {
      id,
      edge: e,
      along,
      model,
      kind: !e.drive
        ? "pedestrian"
        : model && ["bus", "truck", "semi", "van", "service"].includes(model)
          ? "van"
          : "car",
      parked: false,
      stall: false,
      speed: 0,
      distance: 0,
      acceleration: 0,
      turnRate: 0,
      x: 0,
      z: 0,
      yaw,
      priorX: 0,
      priorZ: 0,
      priorYaw: yaw,
    };
    if (
      model &&
      e.lane &&
      e.lane.count > 1 &&
      !e.turns &&
      !["semi", "truck", "bus", "service"].includes(model)
    ) {
      actor.laneGoal = Math.min(
        e.lane.count - 1,
        Math.floor(seed(e.sequence + "/" + along) * e.lane.count),
      );
      actor.laneIndex = actor.laneGoal;
    }
    advanceLane(actor, 0);
    this.position(actor);
    actor.priorX = actor.x;
    actor.priorZ = actor.z;
    return actor;
  }

  private assignWalk(actor: Agent) {
    if (!this.goals.size) return;
    const origin = actor.edge.to,
      prior = new Map<string, Edge>(),
      queue = [origin];
    const destinations: { at: string; category: string; score: number }[] = [];
    for (let i = 0; i < queue.length && i < 160; i++) {
      const key = queue[i],
        category = this.goals.get(key);
      if (category && i > 0) {
        const dayUse = /school|college|office|library|university/.test(
            category,
          ),
          night = this.hour < 6 || this.hour >= 21;
        destinations.push({
          at: key,
          category,
          score:
            seed(actor.id + "/" + Math.floor(actor.distance / 20) + "/" + key) *
            (dayUse && night ? 0.25 : 1),
        });
      }
      for (const e of this.outgoing.get(key) ?? [])
        if (!e.drive && e.to !== origin && !prior.has(e.to)) {
          prior.set(e.to, e);
          queue.push(e.to);
        }
    }
    destinations.sort((a, b) => b.score - a.score);
    const chosen = destinations[0];
    if (!chosen) return;
    const reversed: Edge[] = [];
    let at = chosen.at;
    while (at !== origin) {
      const edge = prior.get(at);
      if (!edge) return;
      reversed.push(edge);
      at = edge.from;
    }
    actor.walk = {
      path: [actor.edge, ...reversed.reverse()],
      index: 0,
      dwell: 0,
    };
    actor.destination = chosen.category;
  }
  get summary() {
    const classes = new Set<FleetClass>();
    let moving = 0,
      people = 0,
      parked = 0;
    for (const a of this.actors) {
      if (a.model) classes.add(a.model);
      if (a.stall) parked++;
      else if (a.edge.drive) moving++;
      else people++;
    }
    return {
      moving,
      people,
      parked,
      classes: [...classes],
      matchedRoads: this.matchedRoads,
    };
  }

  /** Rebind agents on shared directed geometry when a streamed scene changes its local origin. */
  continueFrom(
    old: TrafficNetwork,
    rebase: (x: number, z: number) => XY,
    ego?: MobileObstacle,
  ) {
    this.elapsed = old.elapsed;
    this.carry = old.carry;
    if (!old.actors.length || !this.actors.length) return;
    const seeded = this.actors.splice(0);
    const byEndpoints = new Map(
      this.edges.map((e) => [e.from + "|" + e.to, e]),
    );
    const matches = new Map<Edge, Edge | null>();
    const match = (before: Edge) => {
      if (matches.has(before)) return matches.get(before);
      const a = rebase(...before.a),
        b = rebase(...before.b);
      const result = byEndpoints.get(
        key(a, before.drive, before.level) +
          "|" +
          key(b, before.drive, before.level),
      );
      matches.set(before, result ?? null);
      return result;
    };
    this.nextId = Math.max(old.nextId, ...old.actors.map((a) => a.id + 1));
    this.elapsed = old.elapsed;
    let retainedCars = 0,
      retainedPeople = 0;
    for (const prior of old.actors) {
      if (
        prior.stall ||
        (prior.edge.drive
          ? retainedCars >= this.limits.cars
          : retainedPeople >= this.limits.walkers)
      )
        continue;
      const [x, z] = rebase(prior.x, prior.z);
      if (
        this.focus &&
        Math.hypot(x - this.focus.x, z - this.focus.z) > this.focus.radius * 1.1
      )
        continue;
      const edge = match(prior.edge);
      if (!edge) continue;
      let shuttle: Agent["shuttle"];
      if (prior.shuttle) {
        const path = prior.shuttle.path.map(match);
        if (path.some((e) => !e)) continue;
        shuttle = { ...prior.shuttle, path: path as Edge[] };
      }
      const onward = prior.planned?.to ? match(prior.planned.to) : undefined;
      const actor = {
        ...prior,
        previousApproach: prior.previousApproach ? match(prior.previousApproach) ?? undefined : undefined,
        planned: onward ? { from: edge, to: onward } : undefined,
        clearance: undefined,
        edge,
        shuttle,
        walk: undefined,
        stopServed: prior.stopServed === prior.edge ? edge : undefined,
        priorX: rebase(prior.priorX, prior.priorZ)[0],
        priorZ: rebase(prior.priorX, prior.priorZ)[1],
        along: Math.min(
          edge.length,
          (prior.along * edge.length) / prior.edge.length,
        ),
      };
      if (prior.givingWay) {
        const [x, z] = rebase(prior.givingWay.x, prior.givingWay.z);
        actor.givingWay = { ...prior.givingWay, x, z };
      }
      this.position(actor);
      if (!this.bodyFits(actor) || this.overlapsEgo(actor, ego)) continue;
      if (!actor.edge.drive && prior.walk) {
        const path = prior.walk.path.map(match);
        if (path.every(Boolean))
          Object.assign(actor, { walk: { ...prior.walk, path } });
        else this.assignWalk(actor);
      }
      if (actor.edge.drive) retainedCars++;
      else retainedPeople++;
      this.actors.push(actor);
    }
    // A streamed scene can arrive halfway through a turn. Carry physical
    // occupancy into the new coordinate frame before accepting new bids.
    // Drivers still waiting outside the box can bid again on the next tick.
    const retained = new Map(this.actors.map(actor => [actor.id, actor]));
    for (const { id, until, crossing } of old.reservations.values()) {
      if (!crossing) continue;
      const owner = retained.get(id);
      if (id === playerReservation ? !ego : !owner || owner.parked) continue;
      const point = rebase(...crossing);
      const node = key(point, true, owner?.edge.level ?? 0);
      if (this.junctions.has(node))
        this.reservations.set(node, { id, until, crossing: point });
    }
    // Only seed newly admitted geometry. Repeatedly streaming the same street
    // must not spawn another set behind the actors that already moved along it.
    const sharedEdges = this.signature
      ? undefined
      : new Set(old.edges.map(match));
    const limits = this.limits;
    let cars = this.actors.filter((a) => a.edge.drive).length;
    let walkers = this.actors.length - cars;
    for (const actor of seeded) {
      if (actor.stall) {
        const previous = old.actors.find(
          (a) => a.stall && a.edge.sequence === actor.edge.sequence,
        );
        actor.id = previous?.id ?? this.nextId++;
        this.actors.push(actor);
        continue;
      }
      if (sharedEdges?.has(actor.edge)) continue;
      if (actor.edge.drive ? cars >= limits.cars : walkers >= limits.walkers)
        continue;
      if (actor.shuttle && this.actors.some((a) => a.shuttle)) continue;
      if (
        this.actors.some(
          (a) =>
            Math.abs(
              edgeDeck(a.edge, a.x, a.z, this.ground) -
                edgeDeck(actor.edge, actor.x, actor.z, this.ground),
            ) < 1.5 &&
            Math.hypot(a.x - actor.x, a.z - actor.z) <
              (actor.edge.drive ? 9 : 2),
        )
      )
        continue;
      actor.id = this.nextId++;
      this.actors.push(actor);
      if (actor.edge.drive) cars++;
      else walkers++;
    }
  }

  /** A seek may place the player where synthetic traffic has already been seeded. */
  clearPlacement(ego: MobileObstacle) {
    for (let i = this.actors.length - 1; i >= 0; i--) {
      if (this.overlapsEgo(this.actors[i], ego)) this.actors.splice(i, 1);
    }
  }

  private overlapsEgo(actor: Agent, ego?: MobileObstacle, prior?: XY) {
    if (!ego) return false;
    const actorBody = this.vehicleBody(actor);
    const overlaps = (body: MobileObstacle) => {
      if (Math.abs(actorBody.deck - body.deck) >= 2) return false;
      const separation = bodySeparation(actorBody, body, 0.25);
      return separation < 0 && (!prior || separation <
        bodySeparation({ ...actorBody, x: prior[0], z: prior[1] }, body, 0.25) - 1e-6);
    };
    return overlaps(ego) || (!!ego.trailer && overlaps(ego.trailer));
  }

  // At a lane drop onto an exit ramp the lane ribbons stay separate.
  // Only infer an exit lane when both branches account for every lane.
  private motorwaySplit(e: Edge) {
    if (e.kind !== "motorway" || !e.lane || e.lane.count < 2 || e.turns) return;
    const branches = this.outgoing.get(e.to);
    if (branches?.length !== 2) return;
    const [a, b] = branches;
    const through = a.kind === "motorway" ? a : b;
    const ramp = through === a ? b : a;
    if (through.kind !== "motorway" || ramp.kind !== "motorway_link" ||
        !through.lane || !ramp.lane || ramp.lane.count !== 1 ||
        through.lane.count + 1 !== e.lane.count ||
        e.dx * through.dx + e.dz * through.dz < 0.94 ||
        e.dx * ramp.dx + e.dz * ramp.dz < 0.75) return;
    const bend = through.dx * ramp.dz - through.dz * ramp.dx;
    if (Math.abs(bend) < 0.01) return;
    return { through, ramp, exitIndex: bend > 0 ? 0 : e.lane.count - 1 };
  }

  private nextConnection(actor: Agent): Edge | undefined {
    const e = actor.edge;
    const adjacent = (this.outgoing.get(e.to) ?? []).filter(
      allowsAmbientTraffic,
    );
    let choices = adjacent.filter((next) => next.to !== e.from);
    if (!choices.length && !e.drive) choices = adjacent;
    if (e.rules?.length)
      choices = choices.filter((next) => allowedTurn(e, next, actor.model));
    if (e.turns && choices.length) {
      const fields = e.turns.split("|");
      const field =
        fields.length === e.lane?.count
          ? fields[fields.length - 1 - Math.round(actor.laneIndex ?? 0)]
          : e.turns;
      const allowed = (field ?? "").split(/[;|]/);
      choices = choices.filter((next) => {
        const angle = Math.atan2(
          e.dx * next.dz - e.dz * next.dx,
          e.dx * next.dx + e.dz * next.dz,
        );
        return (
          allowed.includes("none") ||
          allowed.includes("") ||
          allowed.includes(
            Math.abs(angle) < 0.48 ? "through" : angle < 0 ? "left" : "right",
          ) ||
          (allowed.includes(angle < 0 ? "slight_left" : "slight_right") &&
            Math.abs(angle) < 0.85)
        );
      });
    }
    if (actor.model === "semi" && choices.some((next) => next.priority >= 2))
      choices = choices.filter((next) => next.priority >= 2);
    const split = this.motorwaySplit(e);
    if (split) {
      const lane = Math.round(actor.laneIndex ?? 0);
      const preferred = lane === split.exitIndex ? split.ramp : split.through;
      if (choices.includes(preferred)) return preferred;
    }
    return choices[
      (actor.id + Math.floor(actor.distance / 70)) % choices.length
    ];
  }

  /** Keep simulated parking off the replay lane. Moving traffic reacts to the live vehicle. */
  reservePlayback(space?: Physics) {
    if (!space && !this.playbackSpace) return;
    this.playbackSpace = space;
    this.signature = "";
    for (let i = this.actors.length - 1; i >= 0; i--) {
      const actor = this.actors[i];
      actor.clearance = undefined;
      if (!this.bodyFits(actor)) this.actors.splice(i, 1);
    }
  }
  private bodyFits(a: Agent) {
    for (const hazard of this.hazards) {
      const body = this.vehicleBody(a);
      if (Math.abs(body.deck - hazard.deck) < 2 && bodySeparation(body, hazard, 0.2) < 0) return false;
    }
    const structures =
      a.edge.nearBuilding || a.stall ? this.structures : undefined;
    const replay = a.parked ? this.playbackSpace : undefined;
    if (!structures && !replay) return true;
    const deck = edgeDeck(a.edge, a.x, a.z, this.ground);
    const y = this.ground(a.x, a.z) + deck + 0.12;
    const height = a.model ? fleet[a.model][2] : 1.83;
    const length = this.halfLength(a),
      r = a.model ? fleet[a.model][1] / 2 : 0.3;
    const cached = a.clearance;
    if (cached && Math.abs(y - cached.y) < 0.25) {
      const rotation = cached.radial
        ? 0
        : length *
          Math.abs(
            Math.atan2(
              Math.sin(a.yaw - cached.yaw),
              Math.cos(a.yaw - cached.yaw),
            ),
          );
      if (
        Math.hypot(a.x - cached.x, a.z - cached.z) + rotation <
        cached.distance
      )
        return true;
    }
    // Certify a buffered disc first. Along open stretches a heading change does not
    // invalidate it, and several metres of travel can reuse one building query.
    const blocked = (x: number, z: number, radius: number) =>
      structures?.blocked(x, z, y - 0.26, y + height + 0.26, radius) ||
      replay?.blocked(x, z, deck, deck + height, radius);
    const radial = !blocked(a.x, a.z, length + 2);
    if (!radial) {
      const end = Math.max(0, length - r),
        n = Math.max(1, Math.ceil((2 * end) / 0.65));
      const sin = Math.sin(a.yaw),
        cos = Math.cos(a.yaw);
      for (let i = 0; i <= n; i++) {
        const d = -end + (2 * end * i) / n;
        if (blocked(a.x + d * sin, a.z - d * cos, r + 0.29)) return false;
      }
    }
    a.clearance = {
      x: a.x,
      z: a.z,
      y,
      yaw: a.yaw,
      distance: radial ? 1.95 : 0.15,
      radial,
    };
    return true;
  }
  private halfLength(actor: Agent) {
    return actor.model
      ? fleet[actor.model][0] / 2
      : actor.edge.drive
        ? 2.25
        : 0.3;
  }
  private vehicleBody(actor: Agent, x = actor.x, z = actor.z): MobileObstacle {
    const radius = actor.edge.drive
      ? fleet[actor.model ?? "sedan"][1] / 2
      : 0.3;
    return {
      x,
      z,
      radius,
      yaw: actor.yaw,
      halfSegment: Math.max(0, this.halfLength(actor) - radius),
      deck: edgeDeck(actor.edge, x, z, this.ground),
    };
  }

  private blockingVehicle(
    actor: Agent,
    priorX: number,
    priorZ: number,
    yaw: number,
    nearby: readonly Agent[],
  ) {
    const reach = this.halfLength(actor) + 7.7;
    let current: MobileObstacle | undefined;
    let previous: MobileObstacle | undefined;
    for (const other of nearby) {
      if (
        other === actor ||
        Math.abs(actor.x - other.x) > reach ||
        Math.abs(actor.z - other.z) > reach
      )
        continue;
      if (!current) {
        current = this.vehicleBody(actor);
        current.yaw = yaw;
      }
      const body = this.vehicleBody(other);
      if (Math.abs(current.deck - body.deck) > 2) continue;
      const separation = bodySeparation(current, body, other.edge.drive ? 0.35 : 0.12);
      if (separation >= 0) continue;
      previous ??= { ...current, x: priorX, z: priorZ, yaw: actor.yaw };
      // An actor can appear already overlapping after a scene handoff. Allow
      // motions that increase separation so the vehicles can move apart.
      if (separation < bodySeparation(previous, body, other.edge.drive ? 0.35 : 0.12) - 1e-6) return other;
    }
  }

  // Along the straight side of a capsule the lateral distance is
  // constant until the nose has passed. Permit that plateau only ahead
  // of the centre, outside the physical footprint and moving away.
  private separatingFromWalker(actor: Agent, body: MobileObstacle, walker: Agent, x: number, z: number) {
    if (!actor.givingWay?.independentOfPlayer) return false;
    const before = bodyDistanceSq(walker.x, walker.z, { ...body, x, z });
    const after = bodyDistanceSq(walker.x, walker.z, body);
    if (after > before + 1e-9) return true;
    const ahead = (walker.x - x) * Math.sin(body.yaw) - (walker.z - z) * Math.cos(body.yaw);
    return ahead > 0 && after >= (body.radius + 0.32) ** 2 && after >= before - 1e-9 &&
      (walker.x - x) * (body.x - x) + (walker.z - z) * (body.z - z) < 0;
  }

  private backAway(
    actor: Agent,
    dt: number,
    nearby: readonly Agent[],
    buses: readonly { x: number; z: number; yaw: number }[],
    ego?: MobileObstacle,
  ) {
    const remaining = actor.backingMetres ?? 0;
    if (!remaining) return false;
    // A mapped shape vertex may split a legal retreat in two. Only retrace
    // the just-traversed lane, never infer an unseen predecessor or back
    // through an intersection. Check continuity before switching coordinates.
    const previous = actor.previousApproach;
    if (actor.along <= 1e-6 && previous && actor.givingWay?.independentOfPlayer &&
        previous.to === actor.edge.from && previous.level === actor.edge.level &&
        !previous.stop && !previous.signal && !this.junctions.has(previous.to) &&
        previous.dx * actor.edge.dx + previous.dz * actor.edge.dz > 0.95) {
      const probe = { ...actor, edge: previous, along: previous.length,
        laneEntrance: undefined, planned: { from: previous, to: actor.edge } };
      this.position(probe);
      if (Math.hypot(probe.x - actor.x, probe.z - actor.z) < 0.02) {
        actor.previousApproach = undefined;
        actor.laneEntrance = undefined;
        actor.planned = probe.planned;
        actor.edge = previous;
        actor.along = previous.length;
        actor.givingWay.target += previous.length;
      }
    }
    const distance = Math.min(remaining, actor.along, dt * 0.65);
    const { along, x, z } = actor;
    actor.along -= distance;
    this.position(actor);
    const body = this.vehicleBody(actor);
    const rear = this.blockingVehicle(actor, x, z, actor.yaw, nearby);
    if (
      distance <= 1e-6 ||
      rear ||
      this.overlapsEgo(actor, ego, actor.yieldingToEgo || actor.givingWay ? [x, z] : undefined) ||
      nearby.some(
        (other) =>
          !other.edge.drive &&
          Math.abs(
            edgeDeck(other.edge, other.x, other.z, this.ground) - body.deck,
          ) < 2 &&
          bodyDistanceSq(other.x, other.z, body) < (body.radius + 0.65) ** 2 &&
          !this.separatingFromWalker(actor, body, other, x, z),
      ) ||
      (Math.abs(body.deck) < 2 &&
        buses.some(
          (bus) =>
            bodySeparation(
              body,
              { ...bus, deck: 0, radius: 1.25, halfSegment: 4.1 },
              0.35,
            ) < 0,
        )) ||
      !this.bodyFits(actor)
    ) {
      Object.assign(actor, { along, x, z, backingMetres: 0 });
      // A stopped queue may need to open a gap from the back. Only ask a
      // stationary follower in this lane. Its own reverse step runs the same
      // clearance checks, including people, scenery and the player.
      const wait = actor.givingWay;
      // A short bend can separate neighbours in one queue by two shape
      // vertices. Only widen the alignment test for that known lane chain.
      const joined = wait?.independentOfPlayer && rear && rear.planned?.from === rear.edge &&
        actor.previousApproach && rear.planned.to === actor.previousApproach &&
        actor.previousApproach.to === actor.edge.from && !this.junctions.has(rear.edge.to);
      if (wait && rear?.edge.drive && !rear.parked && !rear.shuttle && !rear.givingWay &&
          !rear.yieldingToEgo && rear.speed < 0.1 &&
          (rear.along > 0 || (wait.independentOfPlayer && rear.previousApproach)) &&
          actor.edge.dx * rear.edge.dx + actor.edge.dz * rear.edge.dz > (joined ? 0.75 : 0.95) &&
          (x - rear.x) * actor.edge.dx + (z - rear.z) * actor.edge.dz > 0 &&
          Math.abs((x - rear.x) * actor.edge.dz - (z - rear.z) * actor.edge.dx) < (joined ? 2.3 : 1.2)) {
        const target = rear.along - Math.min(stopSetback, remaining + 0.4);
        rear.givingWay = { ...wait, target: wait.independentOfPlayer ? target : Math.max(0, target) };
      }
      return false;
    }
    actor.speed = 0;
    actor.turnRate = 0;
    actor.acceleration = 0;
    actor.distance += distance;
    actor.backingMetres = Math.max(0, remaining - distance);
    return true;
  }

  // A vehicle queued across a turn can be stationary outside the player's
  // current bounds but inside its path. Let just that vehicle make room.
  // backAway checks every step against the queue, pedestrians and scenery.
  private clearBlockedTurn(actor: Agent, ego?: MobileObstacle) {
    const waiting = actor.givingWay;
    if (waiting) {
      if (this.elapsed < waiting.until && (waiting.independentOfPlayer ||
          (ego && Math.hypot(ego.x - waiting.x, ego.z - waiting.z) < 7))) {
        actor.backingMetres = Math.max(0, actor.along - waiting.target);
        return true;
      }
      actor.givingWay = undefined;
      actor.backingMetres = 0;
    }
    const e = actor.edge;
    if (!ego?.stationary || ego.blockedBy !== actor || actor.speed > 0.15 ||
        !e.drive || actor.shuttle || actor.parked || actor.yieldingToEgo ||
        e.length - actor.along > 10 ||
        e.dx * Math.sin(ego.yaw) - e.dz * Math.cos(ego.yaw) > 0.55 ||
        // After a scene handoff the centre of a crossing car may already
        // be past us while its rear is still across our reserved path.
        ((ego.x - actor.x) * e.dx + (ego.z - actor.z) * e.dz < 0 &&
          this.reservations.get(e.to)?.id !== playerReservation)) {
      actor.conflictSince = undefined;
      return false;
    }
    actor.conflictSince ??= this.elapsed;
    if (this.elapsed - actor.conflictSince < 3) return false;
    actor.conflictSince = undefined;
    // Leave the nose behind the stop line. A fixed nudge can leave a
    // vehicle in the swept turn, causing both drivers to retry forever.
    const setback = stopSetback + this.halfLength(actor);
    const target = Math.max(0, Math.min(actor.along - 1.6, e.length - setback));
    actor.givingWay = { x: ego.x, z: ego.z, until: this.elapsed + 10, target };
    actor.backingMetres = actor.along - target;
    return true;
  }

  private yieldOpposingTurn(actor: Agent, ego: MobileObstacle | undefined, pinned: boolean) {
    const waiting = actor.yieldingToEgo;
    const reset = () => {
      actor.egoBlockedSince = undefined;
      if (waiting) {
        actor.yieldingToEgo = undefined;
        actor.backingMetres = 0;
      }
      return false;
    };
    if (!ego || (!waiting && (!ego.stationary || !pinned || actor.speed > 0.15)))
      return reset();
    const edge = actor.edge;
    const turn = actor.planned?.from === edge ? actor.planned.to : undefined;
    const sx = Math.sin(ego.yaw), sz = -Math.cos(ego.yaw);
    if (
      !turn || !edge.signal || edge.dx * sx + edge.dz * sz > -0.9 ||
      edge.dx * turn.dz - edge.dz * turn.dx > -0.45
    )
      return reset();
    const tail = ego.trailer ?? ego;
    const dx = edge.b[0] - tail.x, dz = edge.b[1] - tail.z;
    const ahead = dx * sx + dz * sz;
    if (ahead < -tail.halfSegment - tail.radius - 1 || ahead > 12 ||
      Math.abs(dx * sz - dz * sx) > 5)
      return reset();

    // Only retreat when the left-turning nose obstructs the player's forward
    // path. A stopped car that can still pass in its lane keeps normal priority.
    const playerPath = { ...ego, x: ego.x + sx, z: ego.z + sz, halfSegment: ego.halfSegment + 1 };
    const obstructing = bodySeparation(this.vehicleBody(actor), playerPath, 0.15) < 0;
    if (waiting) {
      if (obstructing && !actor.backingMetres && this.elapsed >= waiting.retryAt) {
        actor.backingMetres = Math.max(0, Math.min(1.4, 2.8 - (waiting.along - actor.along)));
        waiting.retryAt = this.elapsed + 2.5;
      }
      return true;
    }
    if (!obstructing) return reset();
    actor.egoBlockedSince ??= this.elapsed;
    if (this.elapsed - actor.egoBlockedSince < 1) return false;
    actor.yieldingToEgo = { along: actor.along, retryAt: this.elapsed + 2.5 };
    actor.backingMetres = 1.4;
    return true;
  }

  private position(actor: Agent) {
    const e = actor.edge;
    if (e.drive) {
      const onward = actor.planned?.from === e ? actor.planned.to : undefined;
      // Keep the selected approach and exit on their own lane ribbons. A
      // turning vehicle only crosses an opposing lane after it enters the junction.
      const entrance = actor.laneEntrance;
      const exit = onward ? this.junctionLaneJoint(e, onward, entrance) : undefined;
      const entering = actor.along < e.length / 2;
      const joint = entering ? entrance : exit;
      if (joint?.corner) {
        // Use one tangent-continuous right turn across the two road segments.
        // A sharp miter made cars rotate on the spot beside the opposing queue.
        const { entry, exit: end, span } = joint.corner;
        const distance = entering ? actor.along : actor.along - e.length;
        if (Math.abs(distance) <= span) {
          const t = (1 + distance / span) / 2, u = 1 - t;
          const center = entering ? e.a : e.b;
          const mid = 2 * u * t * e.offset;
          actor.x = center[0] + u * u * entry[0] + mid * joint.normal[0] + t * t * end[0];
          actor.z = center[1] + u * u * entry[1] + mid * joint.normal[1] + t * t * end[1];
        } else {
          actor.x = e.a[0] + e.dx * actor.along - e.dz * e.offset;
          actor.z = e.a[1] + e.dz * actor.along + e.dx * e.offset;
        }
        return;
      }
      // A sharp left into an angled branch used to put the nose across
      // the opposing lane while still queued behind the stop line.
      const sharpLeft = onward && e.dx * onward.dx + e.dz * onward.dz < 0 &&
        e.dx * onward.dz - e.dz * onward.dx < -0.2;
      positionInLane(actor, entrance?.normal, this.motorwaySplit(e) ? [-e.dz, e.dx] : exit?.normal,
        sharpLeft ? stopSetback : undefined);
      if (actor.forkEntrance) {
        // Blend from the actual approach lane, even for a single-lane ramp
        // whose nominal offset is zero. Retain collision checks at each step.
        const span = Math.min(24, e.length * 0.5);
        if (actor.along < span) {
          const t = actor.along / span;
          const w = 1 - t * t * (3 - 2 * t);
          actor.x += w * (e.a[0] + e.dx * actor.along + actor.forkEntrance[0] - actor.x);
          actor.z += w * (e.a[1] + e.dz * actor.along + actor.forkEntrance[1] - actor.z);
        }
      }
      return;
    }
    // Opposing walkers converge at mapped crossing and path junctions.
    const offset = this.walkOffset(actor, actor.along);
    actor.x = e.a[0] + e.dx * actor.along - e.dz * offset;
    actor.z = e.a[1] + e.dz * actor.along + e.dx * offset;
  }

  private walkOffset(actor: Agent, along: number, detour = actor.walkDetour ?? 0) {
    const e = actor.edge;
    return (actor.kind === "pedestrian" && !e.crossing ? 0.29 : e.offset) *
      Math.min(1, along / 5, (e.length - along) / 5) + detour;
  }

  private walkPathClear(actor: Agent, body: MobileObstacle, detour: number, range = 6) {
    const e = actor.edge;
    const start = actor.along;
    const finish = Math.min(start + range, e.length);
    const ramp = Math.min(5, e.length / 2);
    let prior = start;
    let offset = this.walkOffset(actor, start, detour);
    let x = e.a[0] + e.dx * start - e.dz * offset;
    let z = e.a[1] + e.dz * start + e.dx * offset;
    for (const end of [ramp, e.length - ramp, finish]) {
      if (end <= prior || end > finish) continue;
      offset = this.walkOffset(actor, end, detour);
      const nextX = e.a[0] + e.dx * end - e.dz * offset;
      const nextZ = e.a[1] + e.dz * end + e.dx * offset;
      const path = {
        x: (x + nextX) / 2,
        z: (z + nextZ) / 2,
        yaw: Math.atan2(nextX - x, z - nextZ),
        radius: 0.3,
        halfSegment: Math.hypot(nextX - x, nextZ - z) / 2,
        deck: body.deck,
      };
      if (bodySeparation(path, body, 0.06) < 0) return false;
      x = nextX;
      z = nextZ;
      prior = end;
    }
    return true;
  }

  private walkAroundStoppedVehicle(
    actor: Agent,
    dt: number,
    bodies: readonly MobileObstacle[],
    nearby: readonly Agent[],
  ) {
    const e = actor.edge;
    if (
      e.drive ||
      (e.crossing && !actor.crossingCommitted) ||
      !/^(crossing|footway|sidewalk|path|pedestrian)$/.test(e.kind)
    )
      return false;
    const current = actor.walkDetour ?? 0;
    const deck = edgeDeck(e, actor.x, actor.z, this.ground);
    const stopped = bodies.find((body) =>
      body.stationary && Math.abs(body.deck - deck) < 2.4 &&
      bodyDistanceSq(actor.x, actor.z, body) < (body.radius + 2.4) ** 2,
    );
    const obstructed = stopped && !this.walkPathClear(actor, stopped, 0);
    let goal = 0;
    if (obstructed) {
      const width = this.footwayWidths.get(e.source) ?? (e.crossing ? 2.6 : 1.8);
      const limit = Math.max(0, width / 2 - 0.3);
      const ordinary = e.crossing ? 0 : 0.29;
      const side = (actor.z - stopped.z) * e.dx - (actor.x - stopped.x) * e.dz;
      goal = side > 0 ? Math.max(0, Math.min(0.35, limit - ordinary)) : -Math.min(0.35, limit);
      if (e.crossing && goal && limit - Math.abs(goal) >= 0.64 && nearby.some((other) => {
        if (other.id >= actor.id || !other.walkDetour ||
          other.edge.from !== e.to || other.edge.to !== e.from)
          return false;
        const ahead = (other.x - actor.x) * e.dx + (other.z - actor.z) * e.dz;
        return ahead > -0.75 && ahead < 1.8;
      })) {
        // Give the walkers separate paths around the same stationary nose,
        // using the outer part of the marked crossing for only one of them.
        goal = Math.sign(goal) * limit;
      }
      if (!goal || !this.walkPathClear(actor, stopped, goal)) return false;
    }
    const delta = goal - current;
    if (Math.abs(delta) < 1e-6) return false;
    const priorX = actor.x;
    const priorZ = actor.z;
    actor.walkDetour = current + Math.sign(delta) * Math.min(Math.abs(delta), dt * 0.45);
    this.position(actor);
    if (!this.walkDetourFits(actor, priorX, priorZ, bodies, nearby)) {
      actor.walkDetour = current;
      actor.x = priorX;
      actor.z = priorZ;
      return false;
    }
    actor.speed = 0;
    actor.distance += Math.hypot(actor.x - priorX, actor.z - priorZ);
    return true;
  }

  private walkDetourFits(
    actor: Agent,
    priorX: number,
    priorZ: number,
    bodies: readonly MobileObstacle[],
    nearby: readonly Agent[],
  ) {
    const before = this.vehicleBody(actor, priorX, priorZ);
    const after = this.vehicleBody(actor);
    const overlaps = (other: MobileObstacle, margin: number) => {
      if (Math.abs(other.deck - after.deck) >= 2.4) return false;
      const gap = bodySeparation(after, other, margin);
      return gap < 0 && gap < bodySeparation(before, other, margin) - 1e-6;
    };
    return !bodies.some((body) => overlaps(body, 0.06)) &&
      !nearby.some((other) => other !== actor &&
        Math.abs(other.x - actor.x) < 9 && Math.abs(other.z - actor.z) < 9 &&
        overlaps(this.vehicleBody(other), other.edge.drive ? 0.06 : 0.04)) && this.bodyFits(actor);
  }
  step(
    dt: number,
    ego?: MobileObstacle,
    buses: readonly { x: number; z: number; speed: number; yaw: number }[] = [],
  ) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const tick = 1 / 60;
    this.carry += Math.min(dt, 0.5);
    while (this.carry >= tick - 1e-9) {
      this.carry = Math.max(0, this.carry - tick);
      this.advance(tick, ego, buses);
    }
  }
  // Multiple physics ticks often share one frame. Cache membership only.
  // References expose live positions and speeds to every collision check.
  private neighborhoodCache?: {
    actors: Agent[];
    cells: number[];
    at: (x: number, z: number) => Agent[];
    local: Agent[][];
  };

  private neighborhoods() {
    if (this.actors.length <= 24) {
      this.neighborhoodCache = undefined;
      return;
    }
    const prior = this.neighborhoodCache;
    if (prior && prior.actors.length === this.actors.length &&
        this.actors.every((a, i) => prior.actors[i] === a &&
          prior.cells[i] === trafficCellId(a.x, a.z))) return prior;

    return this.rebuildNeighborhoods();
  }

  // Keep the lookup closure out of the scope that captures 'prior' in
  // every(). Otherwise V8 can retain a chain of old grids on every crossing.
  private rebuildNeighborhoods() {
    const grid = new Map<number, Agent[]>();
    const cells: number[] = [];
    for (const a of this.actors) {
      const k = trafficCellId(a.x, a.z);
      cells.push(k);
      const group = grid.get(k);
      if (group) group.push(a);
      else grid.set(k, [a]);
    }
    const neighborhoods = new Map<number, Agent[]>();
    const at = (x: number, z: number) => {
      const cell = trafficCellId(x, z);
      const cached = neighborhoods.get(cell);
      if (cached) return cached;
      const nearby: Agent[] = [];
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++) {
          const group = grid.get(cell + dx * 65537 + dz);
          if (group) nearby.push(...group);
        }
      neighborhoods.set(cell, nearby);
      return nearby;
    };
    this.neighborhoodCache = {
      actors: this.actors.slice(),
      cells,
      at,
      local: this.actors.map((a) => at(a.x, a.z)),
    };
    return this.neighborhoodCache;
  }

  private advance(
    dt: number,
    ego: MobileObstacle | undefined,
    buses: readonly { x: number; z: number; speed: number; yaw: number }[],
  ) {
    this.elapsed += dt;
    if (!this.actors.length && !ego?.junctionRequest) return;
    const bodies = ego?.trailer ? [ego, ego.trailer] : ego ? [ego] : [];
    for (const hazard of this.hazards) bodies.push(hazard);
    const neighborhoods = this.neighborhoods();
    const nearbyAt = neighborhoods?.at;
    const requests = this.junctions.size
      ? new Map<string, { actor: Agent; score: number }>()
      : undefined;
    const waitingLeftTurns = this.unsignalizedTJunctions.size
      ? this.waitingLeftTurns()
      : undefined;
    let actorsById: Map<number, Agent> | undefined;
    for (const [node, reservation] of this.reservations) {
      if (reservation.until > this.elapsed) continue;
      if (reservation.crossing && reservation.id === playerReservation) {
        const [x, z] = reservation.crossing;
        if (ego && [ego, ego.trailer].some((body) => body &&
          Math.hypot(body.x - x, body.z - z) <
            body.radius + body.halfSegment + stopSetback)) continue;
        this.reservations.delete(node);
        continue;
      }
      actorsById ??= new Map(this.actors.map((actor) => [actor.id, actor]));
      const owner = actorsById.get(reservation.id);
      // Do not let the far claim lapse halfway across a short connector.
      // A slow truck may still occupy the first box when its timer expires.
      if (!reservation.crossing && owner && !owner.parked && owner.edge.to === node &&
          !owner.edge.stop && !owner.edge.signal && this.elapsed - reservation.until < 5) {
        const near = this.reservations.get(owner.edge.from);
        if (near?.crossing && near.id === owner.id) continue;
      }
      if (reservation.crossing) {
        // Keep conflicting approaches out until the rear has cleared a lane's
        // width beyond the junction, even when the owner queues at its exit.
        if (owner && !owner.parked) {
          const [x, z] = reservation.crossing;
          if (Math.hypot(owner.x - x, owner.z - z) < this.halfLength(owner) + crossingClearance) {
            // Two already occupied boxes can survive a scene handoff. Only a
            // parallel through movement may use the free opposing lane while
            // the first driver's tail is still inside the clearance buffer.
            const link = owner.edge;
            if (link.from === node && owner.speed < 0.1 && !owner.givingWay &&
                owner.along > this.halfLength(owner) + 1 &&
                link.length - owner.along <= this.halfLength(owner) + stopSetback + 0.2 &&
                this.elapsed - reservation.until > 1 && this.reservations.has(link.to)) {
              const nearby = nearbyAt?.(x, z) ?? this.actors;
              const through = nearby.find((car) => {
                const e = car.edge, next = car.planned?.to;
                return e.drive && !car.parked && !car.shuttle && !car.givingWay &&
                  !car.yieldingToEgo && car.speed < 0.1 && e.to === node && e.from === link.to &&
                  e.length - car.along <= this.halfLength(car) + stopSetback + 0.2 &&
                  (!e.stop || car.stopServed === e) && !this.stopForLight(car) &&
                  car.planned?.from === e && next && e.dx * next.dx + e.dz * next.dz > 0.95 &&
                  this.junctionLaneJoint(e, next, car.laneEntrance) &&
                  Math.abs((car.x - owner.x) * e.dz - (car.z - owner.z) * e.dx) >
                    this.vehicleBody(car).radius + this.vehicleBody(owner).radius + 0.35 &&
                  !this.exitOccupied(car, nearby);
              });
              if (through)
                this.reservations.set(node, { id: through.id, until: this.elapsed + 2.5, crossing: link.a });
            }
            continue;
          }
        }
      }
      this.reservations.delete(node);
    }
    for (const a of this.actors) {
      const e = a.edge;
      a.priorX = a.x;
      a.priorZ = a.z;
      a.priorYaw = a.yaw;
      if (!e.drive || a.parked) continue;
      const remaining = e.length - a.along;
      if (
        e.stop &&
        remaining <= this.halfLength(a) + (e.crosswalkSetback ?? (this.junctions.has(e.to) ? stopSetback : 1)) + 0.35 &&
        a.speed < 0.25
      ) {
        a.stopSeconds = (a.stopSeconds ?? 0) + dt;
        if (a.stopSeconds >= stopDwell) a.stopServed = e;
      }
      if (waitingLeftTurns?.has(a) || a.yieldingToEgo || a.givingWay) {
        const reservation = this.reservations.get(e.to);
        // Release an unused claim. An actor already in the crossing must
        // finish its movement before another approach enters.
        if (reservation?.id === a.id && !reservation.crossing)
          this.reservations.delete(e.to);
        continue;
      }
      if (
        !requests ||
        remaining >
          Math.max(17, (a.speed * a.speed) / 7 + this.halfLength(a) + 1) ||
        !this.junctions.has(e.to) ||
        this.reservations.has(e.to) ||
        (e.stop && a.stopServed !== e) ||
        // Once across the line, finish the movement even if the exit has
        // just filled. Abandoning the claim here would admit cross traffic.
        (remaining >= this.halfLength(a) + stopSetback - 0.1 &&
          this.exitOccupied(a, nearbyAt?.(...e.b) ?? this.actors)) ||
        this.stopForLight(a)
      )
        continue;
      // A driver unable to acquire the far side would win, immediately
      // release the first claim and win again next tick. Leave the first
      // box open for traffic with a usable exit while still behind the line.
      const connector = a.planned?.from === e ? a.planned.to : undefined;
      const half = this.halfLength(a);
      if (remaining >= half + stopSetback - 0.1 && this.pairedExit(e, connector, half)) {
        const far = this.reservations.get(connector.to);
        if (far && far.id !== a.id) continue;
      }
      // Once stopped, order by time at the line instead of road class.
      const score = e.stop
        ? a.stopSeconds ?? 0
        : approachScore(e.roundabout ? 4 : e.yield ? 0 : e.priority, remaining, a.speed);
      const contender = requests.get(e.to);
      if (
        !contender ||
        score > contender.score ||
        (score === contender.score && a.id < contender.actor.id)
      )
        requests.set(e.to, { actor: a, score });
    }
    const player = ego?.junctionRequest;
    if (player && requests) {
      const prior = this.reservations.get(player.node);
      const first = requests.get(player.node);
      player.held = prior ? prior.id !== playerReservation : !!first && first.score >= player.score;
      if (!player.held && !prior) {
        // A narrow median is shorter than a car. A turning route can
        // intersect both carriageways but match only the first stop line.
        const links = this.outgoing.get(player.node)?.filter(link =>
          link.drive && link.length < crossingClearance && !link.stop && !link.signal &&
          this.junctions.has(link.to) && link.level === 0);
        player.held = !!links?.some(link => {
          const owner = this.reservations.get(link.to);
          const contender = requests.get(link.to);
          return owner ? owner.id !== playerReservation : !!contender && contender.score >= player.score;
        });
        if (!player.held) {
          const claim = (node: string, crossing: XY) => {
            requests.delete(node);
            this.reservations.set(node, { id: playerReservation, until: this.elapsed + 2.5, crossing });
          };
          claim(player.node, player.point);
          links?.forEach(link => claim(link.to, link.b));
        }
      }
    }
    if (requests)
      for (const [node, { actor }] of requests)
        this.reservations.set(node, {
          id: actor.id,
          until: this.elapsed + 2.5,
          // A car accelerating from rest can still be inside the box when
          // its initial claim expires, before it switches to the outgoing edge.
          crossing: actor.edge.stop ? actor.edge.b : undefined,
        });

    const localActors = neighborhoods?.local;
    const travelLimits: number[] = [];
    const targets = this.actors.map((actor, i) => {
      const e = actor.edge;
      if (actor.parked) return 0;
      if (actor.walk && actor.walk.dwell > 0) {
        actor.walk.dwell -= dt;
        if (actor.walk.dwell <= 0) {
          actor.walk = undefined;
          actor.destination = undefined;
          this.assignWalk(actor);
        }
        return 0;
      }
      if (actor.shuttle && actor.shuttle.dwell > 0) {
        actor.shuttle.dwell -= dt;
        return 0;
      }
      const half = this.halfLength(actor),
        remaining = e.length - actor.along;
      let following = Infinity;
      let creeping = false;
      let clearance =
        actor.shuttle && actor.shuttle.index === actor.shuttle.path.length - 1
          ? Math.max(0, remaining)
          : Infinity;
      if (e.drive) {
        const red = this.stopForLight(actor);
        const stop = e.stop && actor.stopServed !== e;
        const reservation = this.reservations.get(e.to);
        const occupied = reservation?.crossing && reservation.id !== actor.id;
        const yielding =
          this.junctions.has(e.to) &&
          remaining <=
            Math.max(17, (actor.speed * actor.speed) / 7 + half + 4) &&
          reservation?.id !== actor.id;
        if (stop || occupied || (remaining > half + 0.25 && (red || yielding))) {
          // Leave room for the tail of a vehicle turning across this approach.
          const crossesTraffic = yielding || (red && this.junctions.has(e.to));
          const setback = e.crosswalkSetback ??
            (crossesTraffic || (stop && this.junctions.has(e.to)) ? stopSetback : 1);
          clearance = Math.min(clearance, remaining - half - setback);
        }
        if (waitingLeftTurns?.has(actor) && !(reservation?.id === actor.id && reservation.crossing))
          clearance = Math.min(clearance, remaining - half - 4);
        const connector =
          actor.planned?.from === e ? actor.planned.to : undefined;
        // A divided street can have two junctions closer than the space
        // needed to clear the first and stop before the second. Reserve
        // the far side too, but never pre-empt a sign or a signal.
        // Allow for an opposing truck, even if this car is shorter.
        if (reservation?.id === actor.id && this.pairedExit(e, connector, half)) {
          const far = this.reservations.get(connector.to);
          if (!far) {
            this.reservations.set(connector.to, { id: actor.id, until: this.elapsed + 2.5 });
          } else if (far.id === actor.id) {
            far.until = this.elapsed + 2.5;
          } else if (remaining > half + 0.25) {
            clearance = Math.min(clearance, remaining - half - stopSetback);
            // Two opposing queues must not each hold one half indefinitely.
            if (remaining >= half + stopSetback - 0.1) this.reservations.delete(e.to);
          }
        }
        if (
          connector &&
          (this.isShortJunctionApproach(connector) ||
            (connector.crosswalkSetback && connector.length < half + connector.crosswalkSetback)) &&
          e.dx * connector.dx + e.dz * connector.dz > 0.9
        ) {
          // The stop buffer can extend beyond the last mapped segment. Queue
          // on the feeder so a turning vehicle has room.
          const nextReservation = this.reservations.get(connector.to);
          const reserved = nextReservation && nextReservation.id !== actor.id;
          const gap = remaining + connector.length - half - (connector.crosswalkSetback ?? stopSetback);
          const downstreamRed =
            connector.signal &&
            signalAspect(this.elapsed, connector.dx, connector.dz) !== "green";
          // A short green gap at the end of a phase can strand a queue on
          // the crosswalk. Check that the tail can clear before cross traffic
          // starts. Do not apply this extra hold once over the line.
          const enteringLate = connector.crosswalkSetback && gap >= -0.05 &&
            signalAspect(this.elapsed + (actor.speed < 3 ? 5 : 3), connector.dx, connector.dz) === "red";
          if (reserved || downstreamRed || enteringLate)
            clearance = Math.min(clearance, gap);
        }
      }
      if (
        e.crossing &&
        !actor.crossingCommitted &&
        e.signal &&
        signalAspect(this.elapsed, e.dx, e.dz) !== "green"
      )
        clearance = 0;
      const nearby = localActors?.[i] ?? this.actors;
      if (e.drive) chooseLane(actor, nearby, this.elapsed);
      for (const other of nearby) {
        if (other === actor || e.level !== other.edge.level) continue;
        const x = other.x - actor.x,
          z = other.z - actor.z,
          ahead = x * e.dx + z * e.dz;
        if (ahead < -2 || ahead > 39) continue;
        const side = Math.abs(x * e.dz - z * e.dx);
        if (side > 3.5 && (side > 8 || !e.drive || ahead > 37 || other.speed <= 0 ||
            Math.abs(e.dx * other.edge.dz - e.dz * other.edge.dx) < 0.03)) continue;
        if (
          e.source !== other.edge.source &&
          Math.abs(
            edgeDeck(e, actor.x, actor.z, this.ground) -
              edgeDeck(other.edge, other.x, other.z, this.ground),
          ) > 2
        )
          continue;
        if (e.drive) {
          // Predict an incursion before a walker or merging vehicle reaches
          // the lane. Retain the exact body test for the committed step.
          if (ahead > 0 && side > 1 && actor.speed > 0.1 && other.speed > 0) {
            const sin = e.dx * other.edge.dz - e.dz * other.edge.dx;
            const cos = e.dx * other.edge.dx + e.dz * other.edge.dz;
            const width = fleet[actor.model ?? "sedan"][1];
            const shape = other.edge.drive ? fleet[other.model ?? "sedan"] : undefined;
            const risk = predictConflict(ahead, z * e.dx - x * e.dz,
              other.speed * cos, other.speed * sin, actor.speed, half, width,
              shape?.[0] ?? 0.6, shape?.[1] ?? 0.6, sin, cos);
            if (risk) clearance = Math.min(clearance, risk.gap - 0.85);
          }
          if (side > 3.5) continue;
          const crossing =
            other.edge.crossing && (other.crossingCommitted || other.along > 1);
          const approachingLane =
            (x * e.dz - z * e.dx) *
              (other.edge.dx * e.dz - other.edge.dz * e.dx) <
            0;
          const lateralClearance =
            crossing && approachingLane ? 3.5 : other.edge.drive ? 2.15 : 1.95;
          if (ahead <= 0 || side > lateralClearance) continue;
          // Opposing traffic uses the other lane. At nodes the lane ribbon tapers.
          if (
            other.edge.drive &&
            !other.stall &&
            e.dx * other.edge.dx + e.dz * other.edge.dz < -0.6
          )
            continue;
          if (other.edge.drive || crossing || side < 1.3) {
            const aligned = e.dx * other.edge.dx + e.dz * other.edge.dz;
            if (other.edge.drive && aligned > 0.72 && !other.stall) {
              // On short approaches the following car must stay on its
              // feeder until the lead car can fit behind the stop line.
              const retreat = other.givingWay
                ? Math.max(0, other.along - other.givingWay.target)
                : other.edge.stop && other.speed < 0.15 && this.junctions.has(other.edge.to)
                  ? Math.max(0, stopSetback + this.halfLength(other) - (other.edge.length - other.along))
                  : 0;
              const net = ahead - half - this.halfLength(other) - retreat;
              clearance = Math.min(clearance, net - 1.1);
              const accel = actor.model ? fleet[actor.model][3] : 1.6;
              const comfort = (heavy(actor.model) ? 2.0 : 2.8) * this.traction;
              const closing = actor.speed - other.speed;
              const headway = 1.15 + (actor.id % 7) * 0.065;
              const gap =
                1.5 +
                Math.max(
                  0,
                  actor.speed * headway +
                    (actor.speed * closing) / (2 * Math.sqrt(accel * comfort)),
                );
              const command =
                accel *
                (1 -
                  (actor.speed / e.speed) ** 4 -
                  (gap / Math.max(0.1, net)) ** 2);
              following = Math.min(
                following,
                Math.sqrt(other.speed ** 2 + 2 * comfort * Math.max(0, net - 1.15)),
                Math.max(0, actor.speed + Math.max(-5, command) * dt),
              );
              continue;
            }
            const gap =
              half +
              this.halfLength(other) +
              0.85 +
              Math.min(3, actor.speed * 0.28);
            if (
              other.edge.drive &&
              !other.parked &&
              Math.abs(aligned) < 0.6 &&
              ahead < gap + 1 &&
              actor.speed <= 2 &&
              other.speed <= 2
            ) {
              const otherAhead = -(x * other.edge.dx + z * other.edge.dz);
              const otherSide = Math.abs(x * other.edge.dz - z * other.edge.dx);
              const competing =
                otherAhead > 0 && otherAhead < gap + 1 && otherSide < 2.15;
              // The stop line may be on a feeder rather than the last edge.
              // Let a driver already in the box approach the physical limit
              // before requesting additional room from that queue.
              const feeder = other.planned?.from === other.edge ? other.planned.to : undefined;
              const reservation = e.to === other.edge.to ? this.reservations.get(e.to)?.id :
                feeder && feeder.length < 8 && feeder.to === e.from
                  ? this.reservations.get(e.from)?.id : undefined;
              const mayCreep =
                reservation === actor.id ||
                (reservation !== other.id && actor.id < other.id);
              // Two turning vehicles can block each other's coarse braking
              // envelopes while their bodies still have room. Let one creep
              // under the normal swept-body check and keep the other stopped.
              if ((competing && mayCreep) ||
                  (reservation === actor.id && other.speed < 0.1)) {
                creeping = true;
                continue;
              }
            }
            clearance = Math.min(clearance, ahead - gap);
          }
        } else if (
          !other.edge.drive &&
          other.edge === e &&
          ahead > 0 &&
          ahead < 1.6 &&
          side < 0.6
        ) {
          clearance = Math.min(clearance, Math.max(0, ahead - 0.67) * 0.35);
        } else if (
          e.crossing &&
          !actor.crossingCommitted &&
          other.edge.drive &&
          ahead >= -1 &&
          ahead < e.length + 1 &&
          side < 3.5
        ) {
          // Entry permission is separate from the light. A stopped vehicle
          // across a marked crossing can trap walkers against both flanks.
          // Keep new arrivals on the curb if their path is physically blocked.
          // Walkers already crossing retain priority over the vehicle.
          if (other.speed > 1 ||
              !this.walkPathClear(actor, this.vehicleBody(other), 0, e.length))
            clearance = 0;
        }
      }
      if ((e.drive || e.crossing) && e.level === 0)
        for (const bus of buses) {
          const dx = bus.x - actor.x,
            dz = bus.z - actor.z,
            forward = dx * e.dx + dz * e.dz;
          if (forward <= 0 || forward > 48) continue;
          const alignment = Math.abs(
            e.dx * Math.sin(bus.yaw) - e.dz * Math.cos(bus.yaw),
          );
          const lateral = Math.abs(dx * e.dz - dz * e.dx);
          if (
            lateral <
            1.25 +
              4.1 * Math.sqrt(Math.max(0, 1 - alignment * alignment)) +
              (e.drive ? 1 : 0.35)
          ) {
            clearance = Math.min(
              clearance,
              forward - half - 2.25 - 4.1 * alignment,
            );
          }
        }
      let pinnedByEgo = actor.egoContactAt !== undefined && this.elapsed - actor.egoContactAt < 0.25;
      for (const body of bodies) {
        if (
          Math.abs(edgeDeck(e, actor.x, actor.z, this.ground) - body.deck) >=
          2.4
        )
          continue;
        if (!e.drive && actor.walkDetour && body.stationary &&
          this.walkPathClear(actor, body, actor.walkDetour))
          continue;
        const dx = body.x - actor.x,
          dz = body.z - actor.z,
          ahead = dx * e.dx + dz * e.dz;
        const sx = Math.sin(body.yaw),
          sz = -Math.cos(body.yaw);
        if (e.drive && body.speed && actor.speed > 0 && ahead > 0 && ahead < 32) {
          const sin = e.dx * sz - e.dz * sx, cos = e.dx * sx + e.dz * sz;
          const threat = predictConflict(ahead, dz * e.dx - dx * e.dz, body.speed * cos,
            body.speed * sin, actor.speed, half, fleet[actor.model ?? "sedan"][1],
            (body.radius + body.halfSegment) * 2, body.radius * 2, sin, cos);
          if (threat) clearance = Math.min(clearance, threat.gap - 0.85);
        }
        const longitudinal =
          body.radius + body.halfSegment * Math.abs(sx * e.dx + sz * e.dz);
        const lateral =
          body.radius + body.halfSegment * Math.abs(sx * e.dz - sz * e.dx);
        const actorRadius = e.drive ? fleet[actor.model ?? "sedan"][1] / 2 : 0.3;
        if (
          ahead >= 0 &&
          ahead < 32 &&
          Math.abs(dx * e.dz - dz * e.dx) < lateral + actorRadius + 0.25
        ) {
          const gap = ahead - longitudinal - (e.drive ? half + 0.75 : 0.5);
          // A turn starts near the junction centre and fans out into its
          // lane. A straight-ahead box can pin a van beside a stopped car
          // even when the exit opens to its right. Only crawl if the full
          // lane clears the car. The per-step body check below still applies.
          if (
            e.drive && body.stationary && gap < 0.1 &&
            sx * e.dx + sz * e.dz < -0.95 &&
            actor.along < Math.min(7, e.length / 2) &&
            dx * e.dz - dz * e.dx > 0
          ) {
            const side = actor.laneOffset ?? e.offset;
            const laneGap = (body.x - e.a[0]) * e.dz - (body.z - e.a[1]) * e.dx + side;
            if (laneGap > lateral + actorRadius + 0.25 &&
                bodySeparation(this.vehicleBody(actor), body, 0.15) > 0) {
              creeping = true;
              continue;
            }
          }
          clearance = Math.min(clearance, gap);
          if (body === ego && e.drive && gap < 0.1) pinnedByEgo = true;
        }
      }
      if ((actor.givingWay || actor.conflictSince !== undefined || ego?.blockedBy === actor) &&
        this.clearBlockedTurn(actor, ego))
        clearance = 0;
      else if ((pinnedByEgo || actor.egoBlockedSince !== undefined || actor.yieldingToEgo) &&
        this.yieldOpposingTurn(actor, ego, pinnedByEgo))
        clearance = 0;
      // A target speed alone cannot prevent overshoot when a pedestrian
      // enters inside normal braking distance. Bound this step as well.
      travelLimits[i] = Math.max(0, clearance);
      let speed = e.speed;
      if (!e.drive) speed *= 0.87 + (actor.id % 11) * 0.025;
      if (e.drive && this.junctions.has(e.to) && remaining < 14) {
        const next = actor.planned?.to;
        const turning = e.stop && next && e.dx * next.dx + e.dz * next.dz < 0.8;
        speed = Math.min(speed, turning ? 3.2 : 6);
      }
      return Math.min(
        creeping ? Math.min(speed, 1.6) : speed,
        following,
        e.drive && clearance < Infinity
          ? approachSpeed(clearance, (heavy(actor.model) ? 2.4 : 3.5) * this.traction, Math.min(0.3, Math.max(0, clearance - 2) / 12))
          : Math.sqrt(7 * Math.max(0, clearance)),
      );
    });
    this.actors.forEach((actor, i) => {
      if (actor.parked || (actor.walk && actor.walk.dwell > 0)) return;
      const nearby = localActors?.[i] ?? this.actors;
      if (this.backAway(actor, dt, nearby, buses, ego)) return;
      if ((bodies.length || actor.walkDetour) &&
        this.walkAroundStoppedVehicle(actor, dt, bodies, nearby))
        return;
      const target = targets[i],
        accel = actor.model ? fleet[actor.model][3] : 1.3;
      const priorSpeed = actor.speed;
      const requested = (target - priorSpeed) / dt;
      const urgent = needsEmergencyBrake(actor, travelLimits[i], this.traction);
      const priorAccel = actor.acceleration ?? 0;
      // Ramp throttle back in after a queue moves. A hard stop always wins
      // over the comfort envelope, including a new conflict on this tick.
      const command = actor.edge.drive && !urgent && actor.speed > 0.1
        ? Math.max(Math.min(0, priorAccel) - 8 * dt, Math.min(Math.max(0, priorAccel) + 6 * dt, requested))
        : requested;
      actor.speed = Math.max(0, priorSpeed + dt * Math.max(
        urgent ? (heavy(actor.model) ? -5.5 : -8) : -5,
        Math.min(accel, command),
      ));
      const priorShuttleIndex = actor.shuttle?.index;
      const priorEdge = actor.edge,
        priorAlong = actor.along,
        priorX = actor.x,
        priorZ = actor.z,
        priorWalkDetour = actor.walkDetour;
      const priorRoad = priorEdge.drive
        ? {
            laneGoal: actor.laneGoal,
            laneIndex: actor.laneIndex,
            laneOffset: actor.laneOffset,
            laneEntrance: actor.laneEntrance,
            forkEntrance: actor.forkEntrance,
            indicator: actor.indicator,
            planned: actor.planned,
            stopServed: actor.stopServed,
            stopSeconds: actor.stopSeconds,
            crossingCommitted: actor.crossingCommitted,
            endedAt: actor.endedAt,
          }
        : undefined;
      if (actor.speed * dt > travelLimits[i])
        actor.speed = travelLimits[i] / dt;
      actor.along += actor.speed * dt;
      if (actor.edge.crossing && actor.along > 0.5)
        actor.crossingCommitted = true;
      while (actor.along >= actor.edge.length) {
        const e = actor.edge;
        if (actor.shuttle) {
          const next = actor.shuttle.path[actor.shuttle.index + 1];
          if (!next) {
            actor.along = e.length;
            actor.speed = 0;
            actor.parked = true;
            actor.endedAt = this.elapsed;
            break;
          }
          actor.shuttle.index++;
          actor.along -= e.length;
          actor.edge = next;
          actor.laneEntrance = this.junctionLaneJoint(e, next, actor.laneEntrance);
          continue;
        }
        if (actor.walk) {
          const next = actor.walk.path[actor.walk.index + 1];
          if (next) {
            actor.walk.index++;
            actor.along -= e.length;
            actor.crossingCommitted = e.crossing && next.crossing;
            actor.edge = next;
            continue;
          }
          actor.walk.dwell = 3 + (actor.id % 7);
          actor.along = e.length;
          actor.speed = 0;
          break;
        }
        const next =
          actor.planned?.from === e
            ? actor.planned.to
            : this.nextConnection(actor);
        actor.planned = undefined;
        actor.stopServed = undefined;
        actor.stopSeconds = 0;
        if (!next) {
          actor.along = e.length;
          actor.speed = 0;
          actor.parked = true;
          actor.endedAt = this.elapsed;
          break;
        }
        actor.along -= e.length;
        actor.edge = next;
        actor.laneEntrance = this.junctionLaneJoint(e, next, actor.laneEntrance);
        const split = this.motorwaySplit(e);
        actor.forkEntrance = undefined;
        if (split) {
          const offset = actor.laneOffset ?? e.offset;
          actor.forkEntrance = [-e.dz * offset, e.dx * offset];
          const lane = Math.round(actor.laneIndex ?? 0);
          actor.laneIndex = actor.laneGoal = next === split.ramp
            ? 0
            : Math.max(0, lane - (split.exitIndex === 0 ? 1 : 0));
        } else if (e.drive && next.lane && e.source !== next.source) {
          const bend = e.dx * next.dz - e.dz * next.dx;
          // Enter a cross street in the lane nearest the turn. Crossing
          // several receiving lanes during the turn can pin opposing traffic.
          if (Math.abs(bend) > 0.45) {
            actor.laneGoal = actor.laneIndex =
              bend < 0 ? next.lane.count - 1 : 0;
          }
        }
        actor.crossingCommitted = e.crossing && actor.edge.crossing;
        if (!e.drive && this.signature && this.goals.size && !actor.walk)
          this.assignWalk(actor);
      }
      advanceLane(actor, dt);
      if (
        actor.edge.drive &&
        actor.edge.length - actor.along < Math.max(12, actor.speed * 2.5)
      ) {
        const road = actor.edge;
        if (actor.planned?.from !== road)
          actor.planned = {
            from: road,
            to: actor.shuttle
              ? actor.shuttle.path[actor.shuttle.index + 1]
              : this.nextConnection(actor),
          };
        const next = actor.planned.to;
        if (next) {
          const bend = Math.atan2(
            road.dx * next.dz - road.dz * next.dx,
            road.dx * next.dx + road.dz * next.dz,
          );
          if (Math.abs(bend) > 0.45) actor.indicator = Math.sign(bend);
        }
      }
      if (actor.edge !== priorEdge) actor.walkDetour = undefined;
      this.position(actor);
      // Check either update order. A walker must also see a vehicle that
      // has just turned into the next step on a footway.
      const entersVehicle = !priorRoad && nearby.find((other) => {
        if (!other.edge.drive || Math.abs(other.x - actor.x) > 9 || Math.abs(other.z - actor.z) > 9)
          return false;
        const body = this.vehicleBody(other);
        const separation = bodyDistanceSq(actor.x, actor.z, body);
        return separation < (body.radius + 0.32) ** 2 &&
          separation < bodyDistanceSq(priorX, priorZ, body) &&
          Math.abs(body.deck - edgeDeck(actor.edge, actor.x, actor.z, this.ground)) < 2;
      });
      // A stopped nose can trap a walker at a curb. Ask for space only
      // after sustained contact and only from a stationary driver facing
      // the walker. backAway checks every centimetre against rear traffic.
      const ahead = entersVehicle ? (actor.x - entersVehicle.x) * Math.sin(entersVehicle.yaw) -
        (actor.z - entersVehicle.z) * Math.cos(entersVehicle.yaw) : 0;
      if (entersVehicle && ahead > 0 && !entersVehicle.parked && !entersVehicle.shuttle &&
          entersVehicle.speed < 0.1 && !entersVehicle.givingWay && !entersVehicle.yieldingToEgo) {
        if (actor.walkBlocked?.by !== entersVehicle.id)
          actor.walkBlocked = { by: entersVehicle.id, since: this.elapsed };
        else if (this.elapsed - actor.walkBlocked.since >= 1.5) {
          const retreat = Math.min(3.6, Math.max(1.5, this.halfLength(entersVehicle) + 0.65 - ahead));
          entersVehicle.givingWay = { x: actor.x, z: actor.z, independentOfPlayer: true,
            until: this.elapsed + Math.max(5, retreat / 0.65 + 1.5), target: entersVehicle.along - retreat };
        }
      } else if (actor.walkBlocked) actor.walkBlocked = undefined;
      if (entersVehicle || (priorWalkDetour && !this.walkDetourFits(actor, priorX, priorZ, bodies, nearby))) {
        if (actor.walk && actor.edge !== priorEdge)
          actor.walk.index = Math.max(0, actor.walk.index - 1);
        actor.edge = priorEdge;
        actor.along = priorAlong;
        actor.walkDetour = priorWalkDetour;
        actor.x = priorX;
        actor.z = priorZ;
        actor.speed = 0;
        actor.parked = false;
      }
      for (const body of bodies) {
        const range = body.halfSegment + body.radius + 2.5;
        if (
          Math.abs(
            edgeDeck(actor.edge, actor.x, actor.z, this.ground) - body.deck,
          ) >= 2.4 ||
          Math.abs(actor.x - body.x) > range ||
          Math.abs(actor.z - body.z) > range
        )
          continue;
        const current = actor.edge.drive ? this.vehicleBody(actor) : undefined;
        const separation = current
          ? bodySeparation(current, body, 0.15)
          : bodyDistanceSq(actor.x, actor.z, body) - (body.radius + 0.3) ** 2;
        const priorSeparation = current
          ? bodySeparation({ ...current, x: priorX, z: priorZ, yaw: actor.yaw }, body, 0.15)
          : bodyDistanceSq(priorX, priorZ, body) - (body.radius + 0.3) ** 2;
        if (
          separation < 0 &&
          separation < priorSeparation
        ) {
          if (body === ego && priorRoad) actor.egoContactAt = this.elapsed;
          if (priorRoad) Object.assign(actor, priorRoad);
          if (actor.walk && actor.edge !== priorEdge)
            actor.walk.index = Math.max(0, actor.walk.index - 1);
          if (actor.shuttle && priorShuttleIndex !== undefined)
            actor.shuttle.index = priorShuttleIndex;
          actor.edge = priorEdge;
          actor.along = priorAlong;
          actor.walkDetour = priorWalkDetour;
          actor.x = priorX;
          actor.z = priorZ;
          actor.speed = 0;
          actor.parked = false;
          break;
        }
      }
      let moved = Math.hypot(actor.x - priorX, actor.z - priorZ);
      const goal =
        moved > 0.001
          ? Math.atan2(actor.x - priorX, priorZ - actor.z)
          : actor.yaw;
      const delta = Math.atan2(
        Math.sin(goal - actor.yaw),
        Math.cos(goal - actor.yaw),
      );
      let turn = delta * (1 - Math.exp(-7 * dt));
      const blocker =
        priorRoad &&
        moved > 0.0001 &&
        this.blockingVehicle(
          actor,
          priorX,
          priorZ,
          actor.yaw + turn,
          nearby,
        );
      if (blocker) {
        Object.assign(actor, priorRoad);
        if (actor.shuttle && priorShuttleIndex !== undefined)
          actor.shuttle.index = priorShuttleIndex;
        actor.edge = priorEdge;
        actor.along = priorAlong;
        actor.x = priorX;
        actor.z = priorZ;
        actor.speed = 0;
        actor.parked = false;
        if (actor.blockedById !== blocker.id || actor.blockedSince === undefined) {
          actor.blockedById = blocker.id;
          actor.blockedSince = this.elapsed;
        }
        // A pair of vehicles can approach until their next forward steps
        // conflict. After waiting, give the actor room to yield in reverse.
        if (blocker.edge.drive && this.elapsed - actor.blockedSince > 2.5) {
          const approach = blocker.edge;
          // A stop line can fall on the preceding shape segment. The
          // vehicle still conflicts with the owner of the next junction.
          const feeder = blocker.planned?.from === approach ? blocker.planned.to : undefined;
          const upstream = feeder && feeder.length < 8 && feeder.to === priorEdge.from &&
            this.reservations.get(feeder.to)?.id === actor.id &&
            !this.junctions.has(approach.to) && !approach.stop && !approach.signal;
          const claim = this.reservations.get(approach.to);
          const ownsJunction = claim?.id === actor.id && (
            (claim.crossing && approach.to === priorEdge.from) ||
            (approach.to === priorEdge.to && approach.from !== priorEdge.from)
          );
          // A long vehicle sweeps past the ordinary stop line as it turns.
          const setback = this.halfLength(blocker) +
            Math.max(stopSetback, this.halfLength(actor) + crossingClearance / 2);
          const retreat = setback - (approach.length - blocker.along);
          // Two approaches may merge onto the same exit. Once the lead
          // vehicle turns onto it, backing that vehicle up would keep both
          // noses in conflict. Ask the stationary follower to make room.
          const enteringBehind = feeder?.from === priorEdge.from && feeder.to === priorEdge.to &&
            actor.along < this.halfLength(actor) + crossingClearance;
          if ((upstream || enteringBehind) &&
              !blocker.parked && !blocker.shuttle && blocker.speed < 0.15 &&
              !blocker.givingWay && !blocker.yieldingToEgo && blocker.along > 0.05) {
            // Do not send the owner back into the box every retry. Hold the
            // feeder after it has opened up, until the owner can pass.
            blocker.givingWay = { x: actor.x, z: actor.z, independentOfPlayer: true,
              until: this.elapsed + 9, target: blocker.along - 3.6 };
          } else if (
            ownsJunction &&
            !blocker.parked &&
            !blocker.shuttle &&
            blocker.speed <= 0.15 &&
            retreat > 0.01 &&
            !blocker.backingMetres
          ) {
            // The owner may already be turning or may still be entering.
            // A conflicting queue must leave room at unsignalized nodes too.
            if (!blocker.givingWay && !blocker.yieldingToEgo) {
              // Keep a short hold and propagate the space request if the
              // opposing vehicle is itself backed up against a queue.
              blocker.givingWay = { x: actor.x, z: actor.z, independentOfPlayer: true,
                until: this.elapsed + 6, target: blocker.along - Math.min(1.4, retreat) };
            }
          } else {
            actor.backingMetres = 1.4;
          }
          actor.blockedSince = this.elapsed;
        }
        moved = turn = 0;
      } else if (actor.speed > 0.25) {
        // Millimetres of movement between contact checks are not a release.
        actor.blockedSince = undefined;
        actor.blockedById = undefined;
      }
      actor.turnRate = turn / dt;
      actor.acceleration = (actor.speed - priorSpeed) / dt;
      actor.distance += Math.hypot(actor.x - priorX, actor.z - priorZ);
      actor.yaw += turn;
      if (
        (moved > 0.0001 || Math.abs(turn) > 0.0001) &&
        !this.bodyFits(actor)
      ) {
        // The mapped centerline or corner is incompatible with this body's swept
        // envelope. End the trip at its last verified position.
        actor.edge = priorEdge;
        actor.along = priorAlong;
        actor.x = priorX;
        actor.z = priorZ;
        actor.yaw = actor.priorYaw;
        actor.distance -= moved;
        actor.speed = 0;
        actor.turnRate = 0;
        actor.acceleration = 0;
        actor.parked = true;
        actor.endedAt = this.elapsed;
      }
      if (actor.edge !== priorEdge && !actor.parked) {
        if (priorEdge.drive) actor.previousApproach = priorEdge;
        const reservation = this.reservations.get(priorEdge.to);
        if (reservation?.id === actor.id) {
          reservation.crossing = priorEdge.b;
          reservation.until = this.elapsed + 1.3;
        }
      }
    });
    if (this.signature && this.elapsed >= this.populationUpdate) {
      this.populationUpdate = this.elapsed + 2;
      this.recycleTrips(ego);
    }
  }

  private recycleTrips(ego?: MobileObstacle) {
    const focus = this.focus;
    if (!focus) return;
    // A completed trip ends at the network boundary. New trips enter away from
    // the nearby observer, with new identities and a checked gap in their lane.
    for (let i = this.actors.length - 1; i >= 0; i--) {
      const a = this.actors[i];
      if (canRecycleEndedActor(a, this.elapsed, ego)) this.actors.splice(i, 1);
    }
    let cars =
        this.limits.cars -
        this.actors.filter((a) => a.edge.drive && !a.stall).length,
      people =
        this.limits.walkers - this.actors.filter((a) => !a.edge.drive).length;
    if ((cars <= 0 && people <= 0) || !this.arrivals.length) return;
    for (
      let i = 0;
      i < Math.min(72, this.arrivals.length) && (cars > 0 || people > 0);
      i++
    ) {
      const c = this.arrivals[this.arrivalCursor++ % this.arrivals.length],
        e = c.edge;
      if (e.drive ? cars <= 0 : people <= 0 || e.crossing) continue;
      const x = e.a[0] + e.dx * c.along,
        z = e.a[1] + e.dz * c.along;
      const range = Math.hypot(x - focus.x, z - focus.z);
      if (
        range < Math.min(65, focus.radius * 0.37) ||
        range > focus.radius ||
        (ego && Math.hypot(x - ego.x, z - ego.z) < 16)
      )
        continue;
      const model = e.drive
        ? vehicleClass(
            e.kind,
            e.freight,
            seed(e.sequence + "/" + c.slot + "/" + this.nextId),
            e.priority < 4,
            e.use,
          )
        : undefined;
      if (
        !this.spaceFree(
          x,
          z,
          model ? fleet[model][0] / 2 + 2 : 0.95,
          edgeDeck(e, x, z, this.ground),
        )
      )
        continue;
      if (model && this.insideJunction(e, c.along, model)) continue;
      const actor = this.createActor(e, c.along, model);
      if (!this.bodyFits(actor)) continue;
      if (!e.drive) this.assignWalk(actor);
      this.actors.push(actor);
      if (e.drive) cars--;
      else people--;
    }
  }
}
