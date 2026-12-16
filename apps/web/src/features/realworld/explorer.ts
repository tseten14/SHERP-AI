import { RouteJunctionQueue, routeJunctions, stopSetback } from "./route-junctions";
import { downtownLanes } from "./downtown-lanes";
import { routeLanes, streamedLanes } from "./route-lanes";
import { unmappedRouteStart } from "./route-coverage";
import { declutter, type ScreenPlace } from "./places";
import { Vector3 } from "three";
import { sample, type Journey } from "@/components/navigation/routes";
import { DrivingSurface, drivingSurfaces } from "./driving-surface";
import { gearLabel, playerProfile, sedan } from "./player-vehicle";
import {
  isPlayerChoice,
  playerChoiceClass,
  type PlayerChoice,
  type PlayerClass,
} from "./player-vehicle";
import { annArbor, clamp, frame, type Coord, type XY } from "./geo";
import { intersectsTraffic, type MobileObstacle } from "./mobility-contact";
import type { FlightSpace } from "./flight";
import {
  followHitch,
  trailerPose,
  trailerSurface,
  rideSurface,
  vehicleFits,
  vehiclePathClear,
} from "./ground-vehicle";
import { VehiclePresentation } from "./vehicle-presentation";
import { CameraTrunks, FollowCamera, MouseLook, constrainBoom } from "./follow-camera";
import { SceneInput } from "./scene-input";
import { SimulationClock } from "./simulation-clock";
import { classify, grip, stoppingDistance, type Decision } from "./driving-decisions";
import { Physics, roadSpawn } from "./physics";
import { SceneView, type Layers, type Quality } from "./render";
import { clipRoute, nextWindow } from "./streaming";
import { leadStopScenario } from "./traffic-scenario";
import { Roadworks } from "./roadworks";
import { RouteGuidance } from "./route-guidance";
import { routeProfile } from "./route-profile";
import {
  routeCrossings,
  routeTrafficAdvance,
  routeTrafficBlocker,
  trafficBraking,
  trafficStopMargin,
} from "./route-traffic";
import { surfaceAt } from "./terrain";
import type { TransitSnapshot } from "./transit-observations";
import type { Population } from "./population";
import type { World } from "./world.worker";

export type Snapshot = {
  vehicle?: {
    model: PlayerClass;
    gear: string;
    gradePercent: number;
    speedLimitKmh?: number;
    surface: string;
    trailerAngle: number | null;
    asset: "ready" | "loading" | "fallback";
  };
  population: SceneView["populationCounts"];
  capture: SceneView["captureStatus"];
  preparedReady: boolean;
  at: Coord;
  x: number;
  z: number;
  heading: number;
  kmh: number;
  agl: number;
  distanceM: number;
  simulationSeconds: number;
  contact: boolean;
  routeMissingRoad: boolean;
  yieldingToTraffic: boolean;
  decision?: Decision;
  obstruction?: Coord;
  stoppingAtSign: boolean;
  progress: number;
  timeline: number;
  duration: number;
  traffic: { gap: number | null; phase: string } | null;
  maneuver: string;
  turnMetres?: number;
  fps: number;
  p95: number;
  p99: number;
  medianMs: number;
  lowFps: number;
  stepMs: number;
  textures: number;
  skyline: SceneView["skyline"]["status"];
  triangles: number;
  drawCalls: number;
  objects: number;
  generatedStreetInstances: number;
  guidanceArrows: number;
};
const up = new Vector3(0, 1, 0);
const rad = Math.PI / 180;
type Pose = { x: number; y: number; z: number; yaw: number };
const zero = { x: 0, y: 0, z: 0, yaw: 0 };
const blend = (a: number, b: number, t: number) => a + (b - a) * t;
const angle = (a: number, b: number) =>
  Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class Explorer {
  private readonly view: SceneView;
  private readonly guidance = new RouteGuidance();
  private readonly guidanceContains = (x: number, z: number) =>
    this.inWorld(x, z);
  private readonly guidanceGround = (x: number, z: number, yaw: number) =>
    this.spawnGround(x, z, yaw);
  private readonly vehicleRig: VehiclePresentation;
  private routedSteer = 0;
  private routedAcceleration = 0;
  private routeSignal = 0;
  private traction = 1;
  private diagnostics = false;
  private decision?: Decision;
  private readonly clock = new SimulationClock();
  private readonly input: SceneInput;
  private loop = 0;
  private active = true;
  private last = 0;
  private lastSnapshot = 0;
  private elapsed = 0;
  private readonly timing: number[] = [];
  private world?: World;
  private local = frame([0, 0]);
  private physics = new Physics([]);
  private player = sedan;
  private trailerYaw = 0;
  private previousTrailerYaw = 0;
  private roads = new DrivingSurface([]);
  private readonly mappedDriveSpace: FlightSpace = {
    contains: (x, z) => this.inWorld(x, z),
    blocked: (x, z, b, t, r) =>
      this.physics.blocked(x, z, b, t, r) ||
      this.roads.intersectsDeck(x, z, this.floor(x, z), b + 0.35, t, r),
    ground: (x, z) =>
      this.roads.hasDecks ? this.roadAt(x, z).height : this.floor(x, z),
  };
  private readonly driveSpace: FlightSpace = {
    ...this.mappedDriveSpace,
    blocked: (x, z, b, t, r) =>
      this.mappedDriveSpace.blocked(x, z, b, t, r) ||
      intersectsTraffic(this.view.trafficActors, x, z, b, t, r, this.floor),
  };
  private spawnGround(x: number, z: number, yaw: number) {
    const floor = this.floor(x, z);
    return this.roads.hasDecks
      ? this.roads.sample(x, z, floor, undefined, yaw).height
      : floor;
  }
  private roadAt(x: number, z: number) {
    return this.roads.sample(x, z, this.floor(x, z), this.pose.y);
  }

  private pose: Pose = { ...zero };
  private previous: Pose = { ...zero };
  private target: XY = [0, 0];
  private orbit = 0.48;
  private tilt = 0.68;
  private distance = 400;
  private perspective:
    "Chase" | "Overhead" | "Driver view" | "Cinematic" | "Free orbit" = "Chase";
  private paused = false;
  private contact = false;
  private requireRoadCoverage = false;
  private unmappedRouteDistance = Infinity;
  private routeMissingRoad = false;
  private yieldingToTraffic = false;
  private stoppingAtSign = false;
  private recoveringFromTraffic = false;
  private mappedHit = false;
  private obstruction?: Coord;
  private works?: Roadworks;
  private obstructionSince = 0;
  private trafficBlocker = Infinity;
  private blockingActor?: MobileObstacle["blockedBy"];
  private trafficProbeAt = 0;
  private crossings: ReturnType<typeof routeCrossings> = [];
  private junctions = new RouteJunctionQueue();
  private distanceM = 0;
  private speed = 0;
  private journey?: Journey;
  private matchWindow?: ReturnType<typeof streamedLanes>;
  private profile: ReturnType<typeof routeProfile> = null;
  private routeClock = 0;
  private previousRouteClock = 0;
  private traffic: ReturnType<typeof leadStopScenario> = null;
  private get duration() {
    return (
      this.traffic?.duration ??
      this.profile?.duration ??
      this.journey?.seconds ??
      0
    );
  }
  private readonly fallbackMotion = (time: number) => ({
    progress: this.duration ? clamp(time / this.duration, 0, 1) : 0,
    speed: this.duration
      ? (this.journey?.offsets.at(-1) ?? 0) / this.duration
      : 0,
  });
  private progressAt(time: number) {
    return (this.traffic?.at ?? this.profile?.at ?? this.fallbackMotion)(time)
      .progress;
  }
  private rate = 1;
  private playing = false;
  private tracking = false;
  private cameraTrunks?: CameraTrunks;
  private vegetationVisible = true;
  private readonly followCamera = new FollowCamera();
  private readonly mouseLook = new MouseLook();
  private readonly cameraAnchor = new Vector3();
  private readonly cameraClear = (x: number, y: number, z: number) => {
    const ground = this.floor(x, z);
    return (
      y > ground + 0.18 &&
      !this.physics.blocked(x, z, y - 0.16, y + 0.16, 0.22) &&
      (!this.roads.hasDecks ||
        !this.roads.intersectsDeck(x, z, ground, y - 0.12, y + 0.12, 0.2))
    );
  };
  private cameraBlend = 0;
  private goal = new Vector3();
  private eye = new Vector3();
  private look = new Vector3();
  private labelPoint = new Vector3();
  private lastLabels = 0;
  private labelsEnabled = true;
  private visibleLabels: ScreenPlace[] = [];
  private readonly labelElements = new Map<string, HTMLElement>();
  private readonly hiddenUntil = new Map<string, number>();
  private labelBounds: {
    kind: string;
    l: number;
    t: number;
    r: number;
    b: number;
  }[] = [];
  private routeOrigin?: Coord;
  private waitingStart?: Coord;
  private lastPrefetch = 0;
  private routeLabels: ([number, number, number] | null)[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    private readonly onFrame: (value: Snapshot) => void,
    private readonly onCamera: (value: string) => void,
    private readonly onLabels: (value: ScreenPlace[]) => void,
    onReset: () => void,
    private readonly requestWindow: (
      at: Coord,
      radius: World["radius"],
    ) => void,
  ) {
    this.view = new SceneView(canvas);
    this.view.scene.add(this.guidance.mesh);
    this.vehicleRig = new VehiclePresentation(
      this.view.vehicle,
      this.view.scene,
    );
    this.input = new SceneInput(canvas, {
      acceptsKeys: () => this.active,
      reset: onReset,
      camera: () => this.cycleCamera(),
      onVisibility: () => {
        this.last = 0;
        this.resetInterpolation();
      },
      drag: (dx, dy, pan) => {
        if (this.perspective !== "Free orbit") {
          this.mouseLook.drag(dx, dy);
        } else if (pan) {
          const scale = this.distance * 0.0018;
          this.target = [
            this.target[0] -
              dx * Math.cos(this.orbit) * scale +
              dy * Math.sin(this.orbit) * scale,
            this.target[1] +
              dx * Math.sin(this.orbit) * scale +
              dy * Math.cos(this.orbit) * scale,
          ];
        } else {
          this.orbit -= dx * 0.005;
          this.tilt = clamp(this.tilt + dy * 0.005, 0.17, 1.48);
        }
      },
      zoom: (delta) => {
        if (this.perspective !== "Free orbit") return false;
        this.distance = clamp(
          this.distance * Math.exp(delta * 0.0014),
          16,
          (this.world?.radius ?? 500) * 2.8,
        );
        return true;
      },
    });
    this.loop = requestAnimationFrame(this.animate);
  }

  setActive(active: boolean) {
    if (this.active === active || this.input.closed) return;
    this.active = active;
    this.view.setRenderingFrames(active);
    this.input.clear();
    this.last = 0;
    if (active) this.loop = requestAnimationFrame(this.animate);
    else cancelAnimationFrame(this.loop);
  }

  attachLabel(id: string, element: HTMLElement | null) {
    if (element) this.labelElements.set(id, element);
    else this.labelElements.delete(id);
  }

  setWorld(world: World, preload = false) {
    this.visibleLabels = [];
    this.hiddenUntil.clear();
    this.onLabels([]);
    this.world = world;
    this.local = frame(world.center);
    this.physics = new Physics(world.colliders.concat(world.barriers));
    this.roads = drivingSurfaces(world.roads, (x, z) =>
      surfaceAt(world.grid, x, z),
    );
    this.cameraTrunks = new CameraTrunks(world.trees, this.floor);
    this.target = world.requestedCenter ? this.local.toLocal(world.requestedCenter) : [0, 0];
    this.distance = world.radius * 1.36;
    this.view.setWorld(world);
    if (preload) this.view.prepareDownloadedScene();
    if (this.journey) {
      // Routing can finish before the first world upload. Do not discard it.
      let journey = this.journey;
      if (!this.matchWindow) {
        const lanes = routeLanes(
          journey,
          world.center,
          world.trafficLayout.edges,
        );
        journey = lanes === journey ? downtownLanes(journey) : lanes;
        if (journey !== this.journey) {
          this.journey = journey;
          if (!this.traffic) this.profile = routeProfile(journey, this.player);
        }
      }
      this.updateRouteContext();
      this.seekRoute(this.duration ? this.routeClock / this.duration : 0);
      return;
    }
    this.setJourney(undefined);
  }

  streamWorld(world: World) {
    if (!this.world) return false;
    if (world.originElevation === null && this.world.originElevation !== null)
      throw Error("Elevation for the next area is unavailable.");
    const local = frame(world.center);
    const current = local.toLocal(this.local.toGeo(this.pose.x, this.pose.z));
    const origin = this.waitingStart && local.toLocal(this.waitingStart);
    const covers = ([x, z]: XY) =>
      Math.max(Math.abs(x), Math.abs(z)) < world.radius - 4;
    if (origin ? !covers(origin) : !covers(current)) return false;
    if (origin) {
      this.world = world;
      this.local = local;
      this.physics = new Physics(world.colliders.concat(world.barriers));
      this.roads = drivingSurfaces(world.roads, (x, z) =>
        surfaceAt(world.grid, x, z),
      );
      this.cameraTrunks = new CameraTrunks(world.trees, this.floor);
      this.view.setWorld(world);
      this.updateRouteContext();
      this.seekRoute(this.duration ? this.routeClock / this.duration : 0);
      return true;
    } else {
      const oldGround = this.floor(this.pose.x, this.pose.z);
      const dy = surfaceAt(world.grid, ...current) - oldGround;
      const shift = new Vector3(
        current[0] - this.pose.x,
        dy,
        current[1] - this.pose.z,
      );
      const rebase = (pose: Pose) => {
        const [x, z] = local.toLocal(this.local.toGeo(pose.x, pose.z));
        return {
          ...pose,
          x,
          z,
          y:
            surfaceAt(world.grid, x, z) + (pose.y - this.floor(pose.x, pose.z)),
        };
      };
      // Both ends of the next interpolation must share the incoming origin.
      // Rebase them while this.local and this.floor still describe the old scene.
      this.pose = rebase(this.pose);
      this.previous = rebase(this.previous);
      this.target = local.toLocal(this.local.toGeo(...this.target));
      this.view.camera.position.add(shift);
      this.goal.add(shift);
      this.world = world;
      this.local = local;
      this.physics = new Physics(world.colliders.concat(world.barriers));
      this.roads = drivingSurfaces(world.roads, (x, z) =>
        surfaceAt(world.grid, x, z),
      );
      this.cameraTrunks = new CameraTrunks(world.trees, this.floor);
      this.view.setWorld(world, shift, this.trafficBody());
    }
    this.updateRouteContext();
    return true;
  }

  private prefetch(now: number) {
    if (!this.world || now - this.lastPrefetch < 350) return;
    this.lastPrefetch = now;
    if (this.waitingStart) {
      this.requestWindow(this.waitingStart, this.world.radius);
      return;
    }
    const { x, z } = this.pose,
      radius = this.world.radius;
    if (!this.journey || !this.playing || this.routeClock >= this.duration)
      return;
    const { points, offsets } = this.journey;
    const distance = this.progressAt(this.routeClock) * offsets.at(-1)!;
    // Curves can stay inside one loaded window even when the remainder is
    // longer than the straight-line distance to its edge.
    const edge = radius - this.player.length - 4;
    let fits = Math.max(Math.abs(x), Math.abs(z)) < edge;
    for (let i = points.length - 1; fits && offsets[i] > distance; i--) {
      const [rx, rz] = this.local.toLocal(points[i]);
      fits = Math.max(Math.abs(rx), Math.abs(rz)) < edge;
    }
    if (fits) return;
    const lookahead = Math.min(
      12,
      (radius / Math.max(1, this.speed * this.rate)) * 0.5,
    );
    const ahead = this.local.toLocal(
      sample(
        this.journey,
        this.progressAt(this.routeClock + lookahead * this.rate),
      ).at,
    );
    const next = nextWindow([x, z], ahead, radius);
    if (next) this.requestWindow(this.local.toGeo(...next), radius);
  }

  settings(graphics: Quality, details: boolean) {
    this.view.settings(graphics, details);
  }

  setEnvironment(
    weather: "clear" | "overcast" | "rain" | "snow",
    hour: number,
    perception: boolean,
    dayOfYear = 172,
  ) {
    this.traction = grip(weather);
    this.diagnostics = perception;
    this.view.setEnvironment({ weather, hour, perception, dayOfYear });
    this.vehicleRig.night = clamp(
      0.38 - 1.8 * this.view.solarHeight + (weather === "rain" ? 0.28 : 0),
      0,
      1,
    );
  }

  setTransit(packet: TransitSnapshot) {
    this.view.setTransit(packet);
  }
  setPopulation(config: Population) {
    this.view.setPopulation(config);
  }

  pickSurface(clientX: number, clientY: number) {
    const hit = this.view.pickSurface(clientX, clientY);
    return hit
      ? { ...hit, at: this.local.toGeo(hit.point[0], hit.point[2]) }
      : null;
  }

  private resetInterpolation() {
    this.clock.reset();
    this.previous = { ...this.pose };
    this.previousRouteClock = this.routeClock;
    this.previousTrailerYaw = this.trailerYaw;
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    this.resetInterpolation();
    this.input.clear();
  }

  setLayers(layers: Layers) {
    this.vegetationVisible = layers.vegetation;
    this.view.setLayers(layers);
  }

  setStreetDetail(enabled: boolean) {
    this.view.setStreetDetail(enabled);
  }

  setExperimentalGround(
    enabled: boolean,
    report?: (status: "off" | "withheld" | "missing") => void,
  ) {
    this.view.setExperimentalGround(enabled, report);
  }

  setPlayerVehicle(id: PlayerChoice) {
    if (!isPlayerChoice(id)) return;
    const playerClass = playerChoiceClass(id);
    if (this.player.id === playerClass) {
      this.view.playerModel.select(playerClass);
      return;
    }
    this.player = playerProfile(playerClass);
    this.trailerYaw = this.previousTrailerYaw = this.pose.yaw;
    this.speed = 0;
    this.view.playerModel.select(playerClass);
  }

  setJourney(
    journey: Journey | undefined,
    leadStop = false,
    requireRoadCoverage = false,
    roadworks = false,
  ) {
    this.requireRoadCoverage = requireRoadCoverage;
    this.routeOrigin = journey?.points[0];
    this.matchWindow = journey && requireRoadCoverage ? streamedLanes(journey) : undefined;
    if (journey && this.world && !this.matchWindow) {
      const lanes = routeLanes(journey, this.world.center, this.world.trafficLayout.edges);
      journey = lanes === journey ? downtownLanes(journey) : lanes;
    }
    this.works?.dispose();
    this.works = undefined;
    this.view.setHazards([]);
    if (roadworks && journey) {
      const length = journey.offsets.at(-1)!;
      for (let d = Math.min(290, length * 0.65); d >= 32; d -= 8) {
        const p = sample(journey, d / length);
        const [x, z] = this.local.toLocal(p.at);
        if (!this.inWorld(x, z) ||
            this.view.trafficActors.some(a => Math.hypot(x - a.x, z - a.z) < 12)) continue;
        this.works = new Roadworks(p.at, p.bearing * rad);
        this.view.scene.add(this.works.group);
        break;
      }
    }
    this.journey = journey;
    this.traffic =
      journey && leadStop
        ? leadStopScenario(
            journey.offsets.at(-1)!,
            journey.seconds,
            this.player,
          )
        : null;
    this.profile =
      journey && !this.traffic ? routeProfile(journey, this.player) : null;
    this.previousRouteClock = this.routeClock = 0;
    this.waitingStart = undefined;
    this.updateRouteContext();
    this.reset();
  }

  get hasObstruction() { return Boolean(this.obstruction || this.works); }

  /** Replan only onto a common lane prefix. Preserve the rig, trailer, live
   * traffic and elapsed distance. A late response cannot jump a missed turn. */
  tryDetour(route: Journey) {
    if (!this.world || !this.journey || this.traffic || !this.playing || !this.hasObstruction) return false;
    const match = this.requireRoadCoverage ? streamedLanes(route) : undefined;
    const center = this.world.center, edges = this.world.trafficLayout.edges;
    const lanes = match ? match(center, edges) : routeLanes(route, center, edges);
    const next = !match && lanes === route ? downtownLanes(route) : lanes;
    const old = this.journey;
    const length = old.offsets.at(-1)!;
    const d = this.progressAt(this.routeClock) * length;
    const total = next.offsets.at(-1)!;
    if (total <= d + this.player.bodyLength) return false;
    // Validate the traversed path as well as the current tangent. Reject
    // branches which happen to cross or rejoin behind the vehicle.
    for (let s = d; s >= 0; s -= 5) {
      const before = sample(old, s / length), after = sample(next, s / total);
      const [x, z] = this.local.toLocal(before.at), [u, v] = this.local.toLocal(after.at);
      if (Math.hypot(x - u, z - v) > 0.05 ||
          Math.abs(angle(before.bearing * rad, after.bearing * rad)) > 0.02) return false;
    }
    const profile = routeProfile(next, this.player);
    if (!profile) return false;
    let low = 0, high = profile.duration;
    for (let i = 0; i < 32; i++) {
      const t = (low + high) / 2;
      if (profile.at(t).progress * total > d) high = t;
      else low = t;
    }
    this.matchWindow = match;
    this.journey = next;
    this.profile = profile;
    this.routeClock = this.previousRouteClock = low;
    this.recoveringFromTraffic = true;
    this.contact = this.mappedHit = false;
    this.updateRouteContext();
    return true;
  }

  private updateRouteContext() {
    if (!this.world) return;
    if (this.works) {
      const [x, z] = this.local.toLocal(this.works.at);
      this.works.group.visible = this.inWorld(x, z);
      if (this.works.group.visible)
        this.works.place([x, z], this.spawnGround(x, z, this.works.body.yaw), this.floor(x, z));
      this.view.setHazards(this.works.group.visible ? [this.works.body] : []);
    }
    if (this.matchWindow)
      this.journey = this.matchWindow(this.world.center, this.world.trafficLayout.edges);
    this.trafficProbeAt = 0;
    this.obstruction = undefined;
    this.trafficBlocker = Infinity;
    this.blockingActor = undefined;
    this.unmappedRouteDistance =
      this.requireRoadCoverage && this.journey
        ? (unmappedRouteStart(this.journey, this.world) ?? Infinity)
        : Infinity;
    this.routeMissingRoad = false;
    const points = this.journey?.points.map(this.local.toLocal) ?? [];
    this.crossings = this.journey ? routeCrossings(points, this.journey.offsets, this.world.roads) : [];
    this.junctions = new RouteJunctionQueue(this.journey
      ? routeJunctions(points, this.journey.offsets, this.world.trafficLayout, this.player.bodyLength / 2)
      : []);
    this.junctions.seek(this.progressAt(this.routeClock) * (this.journey?.offsets.at(-1) ?? 0));
    const chunks = clipRoute(points, this.world.radius);
    this.view.reserveRoute(chunks, this.player);
    this.routeLabels = chunks.flatMap((chunk, index) => [
      ...(index ? [null] : []),
      ...chunk.map(([x, z], i): [number, number, number] => {
        const a = chunk[Math.max(0, i - 1)],
          b = chunk[Math.min(chunk.length - 1, i + 1)];
        return [
          x,
          this.spawnGround(x, z, Math.atan2(b[0] - a[0], a[1] - b[1])) + 0.5,
          z,
        ];
      }),
    ]);
  }

  seekRoute(fraction: number) {
    if (!this.journey) return;
    let clock = clamp(fraction, 0, 1) * this.duration;
    const length = this.journey.offsets.at(-1)!;
    const lastMapped = this.unmappedRouteDistance - trafficStopMargin;
    this.routeMissingRoad = this.progressAt(clock) * length > lastMapped;
    if (this.routeMissingRoad) {
      let low = 0, high = clock;
      for (let i = 0; i < 18; i++) {
        const middle = (low + high) / 2;
        if (this.progressAt(middle) * length <= lastMapped) low = middle;
        else high = middle;
      }
      clock = low;
    }
    this.previousRouteClock = this.routeClock = clock;
    const progress = this.progressAt(this.routeClock);
    this.junctions.seek(progress * length);
    this.speed = 0;
    this.routedSteer = this.routedAcceleration = this.routeSignal = 0;
    this.trafficBlocker = Infinity;
    this.contact = this.mappedHit = false;
    this.obstruction = undefined;
    this.trafficProbeAt = 0;
    this.stoppingAtSign = false;
    this.yieldingToTraffic = this.recoveringFromTraffic = false;
    this.tracking = false;
    const point = sample(this.journey, progress);
    const requested = this.local.toLocal(point.at);
    const spawn = lastMapped < 0 ? this.safeSpawn(requested) : undefined;
    const [x, z] = spawn?.at ?? requested;
    this.waitingStart = this.inWorld(x, z)
      ? undefined
      : progress === 0
        ? this.routeOrigin
        : point.at;
    const timeline = this.duration ? clock / this.duration : 0;
    if (this.waitingStart) return timeline;
    const yaw = spawn?.yaw ?? point.bearing * rad;
    this.pose = {
      x,
      z,
      y: this.spawnGround(x, z, yaw),
      yaw,
    };
    this.trailerYaw = this.previousTrailerYaw = this.pose.yaw;
    this.previous = { ...this.pose };
    this.view.placeTrafficEgo(this.trafficBody());
    return timeline;
  }

  setPlayback(playing: boolean, rate: number) {
    this.playing = playing;
    this.rate = rate;
  }

  showValidation(layer: import("./spatial-diagnostics").ValidationLayer) {
    this.view.showValidation(this.world, layer);
  }

  setLabelsEnabled(enabled: boolean) {
    if (this.labelsEnabled === enabled) return;
    this.labelsEnabled = enabled;
    this.lastLabels = 0;
    if (!enabled) {
      this.visibleLabels = [];
      this.hiddenUntil.clear();
      this.onLabels([]);
    }
  }

  setSceneOverlays(visible: boolean) {
    this.view.setSceneOverlays(visible);
    this.guidance.mesh.visible = visible;
  }

  setCameraRig(height: number, angle: number) {
    this.followCamera.configure(height, angle);
  }

  setCamera(name: string) {
    if (
      name !== "Chase" &&
      name !== "Overhead" &&
      name !== "Driver view" &&
      name !== "Cinematic" &&
      name !== "Free orbit"
    )
      return;
    if (name === "Free orbit" && this.perspective !== name) {
      this.target = [this.pose.x, this.pose.z];
      this.orbit = -this.pose.yaw;
      this.distance = 24;
      this.tilt = 0.48;
    }
    this.perspective = name;
    this.mouseLook.reset();
    this.cameraBlend = 0.55;
    this.onCamera(name);
  }

  cycleCamera() {
    this.setCamera(
      this.perspective === "Chase"
        ? "Overhead"
        : this.perspective === "Overhead"
          ? "Driver view"
          : "Chase",
    );
  }

  recenter() {
    this.mouseLook.reset();
    if (this.perspective === "Free orbit") {
      this.target = [this.pose.x, this.pose.z];
      this.orbit = -this.pose.yaw;
      this.tilt = 0.48;
    }
    this.tracking = false;
  }

  reset() {
    this.playing = false;
    this.mouseLook.reset();
    this.clock.reset();
    this.distanceM = 0;
    this.contact = false;
    this.stoppingAtSign = false;
    this.yieldingToTraffic = this.recoveringFromTraffic = false;
    this.speed = 0;
    this.routedSteer = this.routedAcceleration = this.routeSignal = 0;
    this.previousRouteClock = this.routeClock = 0;
    this.tracking = false;
    if (this.journey) {
      this.seekRoute(0);
      return;
    }
    // A prepared window is anchored to its grid cell, not the searched place.
    const spawn = this.safeSpawn(
      this.world?.requestedCenter
        ? this.local.toLocal(this.world.requestedCenter)
        : [0, 0],
    );
    const [x, z] = spawn.at;
    this.waitingStart = undefined;
    this.pose = {
      x,
      y: rideSurface(
        x,
        z,
        spawn.yaw,
        (px, pz) => this.spawnGround(px, pz, spawn.yaw),
        this.player,
      ).height,
      z,
      yaw: spawn.yaw,
    };
    this.trailerYaw = this.previousTrailerYaw = spawn.yaw;
    this.previous = { ...this.pose };
  }

  private safeSpawn(at: XY) {
    if (!this.world) return { at, yaw: 0 };
    const road = roadSpawn(
      this.world.roads,
      at,
      true,
      annArbor(this.local.bounds(this.world.radius)),
    );
    const space = this.roads.hasDecks
      ? {
          ...this.driveSpace,
          ground: (x: number, z: number) => this.spawnGround(x, z, road.yaw),
        }
      : this.driveSpace;
    const open = ([x, z]: XY) =>
      vehicleFits(space, x, z, road.yaw, this.player);
    if (open(road.at)) return road;
    for (let r = 2; r <= 100; r += 2) {
      for (let a = 0; a < 8; a++) {
        const offset = (a * Math.PI) / 4;
        const p: XY = [
          road.at[0] + Math.sin(offset) * r,
          road.at[1] + Math.cos(offset) * r,
        ];
        if (open(p)) return { at: p, yaw: road.yaw };
      }
    }
    return road;
  }

  private readonly floor = (x: number, z: number) =>
    this.world ? surfaceAt(this.world.grid, x, z) : 0;
  private inWorld(x: number, z: number) {
    return Math.max(Math.abs(x), Math.abs(z)) < (this.world?.radius ?? 0) - 1;
  }
  private trafficBody(): MobileObstacle {
    const stationary = Math.abs(this.speed) < 0.1;
    const trailerBody = this.player.trailer
      ? trailerPose(
          this.player,
          this.pose.x,
          this.pose.z,
          this.pose.yaw,
          this.trailerYaw,
        )
      : null;
    return {
      trailer: trailerBody
        ? {
            ...trailerBody,
            stationary,
            halfSegment: (trailerBody.length - this.player.width) / 2,
            radius: this.player.width / 2,
            deck:
              this.driveSpace.ground(trailerBody.x, trailerBody.z) -
              this.floor(trailerBody.x, trailerBody.z),
          }
        : undefined,
      stationary,
      speed: this.speed,
      blockedBy: stationary && this.playing && this.yieldingToTraffic
        ? this.blockingActor : undefined,
      x: this.pose.x,
      z: this.pose.z,
      yaw: this.pose.yaw,
      deck: this.pose.y - this.floor(this.pose.x, this.pose.z),
      halfSegment: Math.max(
        0,
        (this.player.bodyLength - this.player.width) / 2,
      ),
      radius: this.player.width / 2,
    };
  }

  private tick = (dt: number) => {
    if (!this.world || this.paused || !this.view.preparedReady) return;
    this.elapsed += dt;
    this.decision = undefined;
    const ego = this.trafficBody();
    const routeDistance = this.journey
      ? this.progressAt(this.routeClock) * this.journey.offsets.at(-1)!
      : 0;
    const brake = trafficBraking(this.player) * this.traction;
    const seconds = this.view.signalSeconds + dt;
    const signal = this.junctions.aspect(seconds);
    const request = this.playing && this.journey && !this.waitingStart
      ? this.junctions.request(routeDistance, this.speed, dt, this.trafficBlocker, seconds, brake)
      : undefined;
    if (request && !request.held) ego.junctionRequest = request;
    this.view.stepTraffic(dt, ego);
    const stopLimit = this.junctions.limit(request, routeDistance) + trafficStopMargin;
    this.previous = { ...this.pose };
    this.previousTrailerYaw = this.trailerYaw;
    this.previousRouteClock = this.routeClock;
    this.contact = false;
    this.stoppingAtSign = false;
    this.yieldingToTraffic = false;
    const route = this.journey;
    if (
      !route ||
      !this.playing ||
      this.waitingStart ||
      this.routeClock >= this.duration
    ) {
      this.speed = 0;
      return;
    }
    const deadline = Math.min(this.duration, this.routeClock + dt);
    const at = this.traffic?.at ?? this.profile?.at ?? this.fallbackMotion;
    const length = route.offsets.at(-1)!;
    if (this.unmappedRouteDistance < trafficStopMargin) {
      this.routeMissingRoad = true;
      this.speed = 0;
      return;
    }
    if (this.elapsed >= this.trafficProbeAt) {
      this.trafficProbeAt = this.elapsed + 0.066;
      const speed = Math.max(this.speed, at(deadline).speed);
      this.mappedHit = false;
      this.blockingActor = undefined;
      this.trafficBlocker = routeTrafficBlocker({
        speed: this.speed,
        actorHit: (actor) => {
          this.blockingActor = actor;
        },
        mappedHit: (at) => {
          if (!this.obstruction) this.obstructionSince = this.elapsed;
          this.obstruction = at;
          this.mappedHit = true;
        },
        route,
        distance: routeDistance,
        lookAhead:
          (this.junctions.nextDistance - routeDistance < 16 ? this.player.bodyLength + 2 * stopSetback : 10) +
          speed * (0.2 + 0.066) +
          stoppingDistance(speed, brake),
        pose: this.pose,
        trailerYaw: this.trailerYaw,
        vehicle: this.player,
        toLocal: this.local.toLocal,
        actors: this.view.trafficActors,
        crossings: this.crossings,
        space: this.mappedDriveSpace,
        terrain: this.floor,
      });
      if (!this.mappedHit) this.obstruction = undefined;
    }
    const stopping = stopLimit < this.trafficBlocker;
    const obstacle = Math.min(stopLimit, this.trafficBlocker);
    const mapLimitsRoute = this.unmappedRouteDistance < obstacle;
    const step = routeTrafficAdvance({
      at,
      length,
      clock: this.routeClock,
      deadline,
      blocker: Math.min(this.unmappedRouteDistance, obstacle),
      speed: this.speed,
      dt,
      recovering: this.recoveringFromTraffic,
      brake,
      accelerationBefore: this.routedAcceleration,
      vehicle: this.player,
    });
    this.routeMissingRoad = mapLimitsRoute && step.yielding;
    this.contact = !mapLimitsRoute && !stopping && this.mappedHit && step.yielding;
    this.yieldingToTraffic = !mapLimitsRoute && !this.contact && step.yielding;
    this.stoppingAtSign = stopping && this.junctions.atSign && this.yieldingToTraffic;
    if (this.stoppingAtSign) this.blockingActor = undefined;
    if (this.diagnostics) {
      const actor = !stopping && !mapLimitsRoute && !this.mappedHit ? this.blockingActor : undefined;
      const object = actor && classify(actor);
      const gap = Math.max(0, Math.min(this.unmappedRouteDistance, obstacle) - routeDistance - trafficStopMargin);
      const relative = this.speed - (actor?.speed ?? 0) * Math.cos((actor?.yaw ?? 0) - this.pose.yaw);
      const braking = Math.max(0, (this.speed - step.speed) / dt);
      const behavior = braking > brake + 0.1 ? "Emergency braking" :
        this.routeMissingRoad ? "Road unavailable" : this.contact ? "Obstacle ahead" :
        stopping ? signal === "red" ? "Red light" : signal === "amber" ? "Amber light" :
          this.junctions.atSign ? "Stop sign" : "Waiting for intersection" :
        actor?.category === "roadblock" ? "Road closure" :
        actor?.kind === "pedestrian" ? "Yielding to pedestrian" :
        actor ? (actor.speed ?? 0) < 0.1 ? "Stopped vehicle ahead" : "Following traffic" :
        step.recovering ? "Resuming" : "Following route";
      this.decision = { behavior, object, signal, braking, target: step.target,
        stopping: stoppingDistance(this.speed, brake), gap: Number.isFinite(gap) ? gap : undefined,
        relative: actor ? relative : undefined,
        ttc: actor && relative > 0.1 ? (gap + trafficStopMargin) / relative : undefined };
    }
    this.recoveringFromTraffic = step.recovering;
    if (step.clock === this.routeClock) {
      this.routedAcceleration = clamp(-this.speed / dt, -8, 0);
      this.speed = 0;
      return;
    }
    const r = sample(route, at(step.clock).progress);
    const [x, z] = this.local.toLocal(r.at);
    if (!this.inWorld(x, z)) {
      this.speed = 0;
      return;
    }
    const trailer = followHitch(
      this.player,
      this.pose,
      x,
      z,
      r.bearing * rad,
      this.trailerYaw,
    );
    if (
      !vehiclePathClear(
        this.driveSpace,
        this.pose,
        x,
        z,
        r.bearing * rad,
        this.player,
        this.trailerYaw,
        trailer,
      )
    ) {
      this.contact = !vehiclePathClear(
        this.mappedDriveSpace,
        this.pose,
        x,
        z,
        r.bearing * rad,
        this.player,
        this.trailerYaw,
        trailer,
      );
      this.yieldingToTraffic = !this.contact;
      this.recoveringFromTraffic = this.yieldingToTraffic;
      this.trafficProbeAt = 0;
      this.routedAcceleration = clamp(-this.speed / dt, -8, 0);
      this.speed = 0;
      return;
    }
    this.trailerYaw = trailer;
    this.distanceM += Math.hypot(x - this.pose.x, z - this.pose.z);
    this.routeClock = step.clock;
    const priorSpeed = this.speed;
    this.speed = step.speed;
    this.routedAcceleration = clamp((this.speed - priorSpeed) / dt, -8, 5);
    const distance = Math.hypot(x - this.pose.x, z - this.pose.z);
    this.routedSteer =
      distance > 0.001
        ? clamp(
            Math.atan(
              (this.player.wheelbase * angle(this.pose.yaw, r.bearing * rad)) /
                distance,
            ),
            -0.53,
            0.53,
          )
        : 0;
    const turn = route.turns[r.next];
    const upcoming =
      turn &&
      route.offsets[turn.begin_shape_index] - r.d <
        Math.max(10, this.speed * 2.5)
        ? turn.instruction.toLowerCase()
        : "";
    this.routeSignal = upcoming.includes("left")
      ? -1
      : upcoming.includes("right")
        ? 1
        : Math.abs(this.routedSteer) > 0.15
          ? Math.sign(this.routedSteer)
          : 0;
    this.pose = {
      x,
      y: rideSurface(x, z, r.bearing * rad, this.driveSpace.ground, this.player)
        .height,
      z,
      yaw: r.bearing * rad,
    };
  };

  private animate = (now: number) => {
    this.loop = requestAnimationFrame(this.animate);
    const dt = this.last ? (now - this.last) / 1000 : 1 / 60;
    this.last = now;
    if (!this.world || document.hidden) return;
    const stepStart = performance.now();
    const before = this.elapsed;
    // Route pause leaves traffic running at 1×. A simulation pause stops all ticks.
    const t = this.paused ? 1 : this.clock.advance(dt, this.tick, this.playing ? this.rate : 1);
    const simulationDt = this.elapsed - before;
    const stepMs = performance.now() - stepStart;
    this.prefetch(now);
    const x = blend(this.previous.x, this.pose.x, t),
      y = blend(this.previous.y, this.pose.y, t),
      z = blend(this.previous.z, this.pose.z, t);
    const yaw = this.previous.yaw + angle(this.previous.yaw, this.pose.yaw) * t;
    const { camera, vehicle } = this.view;
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    vehicle.visible = this.perspective !== "Driver view";
    vehicle.position.set(x, y + 0.075, z);
    const surface = rideSurface(x, z, yaw, this.driveSpace.ground, this.player);
    // Blend visible suspension over terrain cell edges without changing wheel contact.
    const tiltBlend = this.tracking ? -Math.expm1(-12 * dt) : 1;
    vehicle.rotation.set(
      blend(vehicle.rotation.x, surface.pitch, tiltBlend),
      -yaw,
      blend(vehicle.rotation.z, surface.roll, tiltBlend),
      "YXZ",
    );
    const shownClock = blend(this.previousRouteClock, this.routeClock, t);
    const traffic = this.waitingStart
      ? undefined
      : this.traffic?.at(shownClock);
    let leadPosition: [number, number, number, number] | null = null;
    if (this.journey && traffic?.leadProgress != null) {
      const lead = sample(this.journey, traffic.leadProgress);
      const [lx, lz] = this.local.toLocal(lead.at);
      if (this.inWorld(lx, lz))
        leadPosition = [
          lx,
          this.spawnGround(lx, lz, lead.bearing * rad),
          lz,
          -lead.bearing * rad,
        ];
    }
    this.view.setLeadVehicle(leadPosition);
    const travel = this.journey
      ? this.progressAt(shownClock) * this.journey.offsets.at(-1)!
      : 0;
    if (this.diagnostics) this.view.perception.corridor(
      this.decision && !this.waitingStart ? this.journey : undefined, travel,
      this.player.bodyLength / 2 + (this.decision?.stopping ?? 0), this.player.width,
      this.local.toLocal, this.guidanceGround,
    );
    this.guidance.update(
      this.waitingStart || !this.guidance.mesh.visible
        ? undefined
        : this.journey,
      travel,
      this.local.toLocal,
      this.guidanceContains,
      this.guidanceGround,
      this.unmappedRouteDistance,
    );
    const steer = this.routedSteer;
    const braking = this.speed < 0.1 || this.routedAcceleration < -0.6;
    this.vehicleRig.update(
      true,
      x,
      y,
      z,
      yaw,
      vehicle.rotation.x,
      simulationDt,
      this.speed,
      this.routedAcceleration,
      steer,
      braking,
      this.routeSignal,
      this.elapsed,
      this.player,
    );
    this.view.animateWheels(steer, travel);
    const shownTrailer =
      this.previousTrailerYaw +
      angle(this.previousTrailerYaw, this.trailerYaw) * t;
    this.view.playerModel.animate(
      steer,
      travel,
      angle(shownTrailer, yaw),
      this.routedAcceleration,
      this.speed,
      this.player,
      simulationDt,
      braking,
      this.player.trailer
        ? trailerSurface(
            this.player,
            x,
            z,
            yaw,
            shownTrailer,
            this.driveSpace.ground,
          )
        : null,
      this.routeSignal,
      this.elapsed,
      this.vehicleRig.night,
    );
    let targetFov = 48;
    this.view.positionVehicleContact(y, this.player);
    if (this.perspective === "Free orbit") {
      const [tx, tz] = this.target,
        ty = this.floor(tx, tz);
      const h = this.distance * Math.cos(this.tilt);
      this.eye.set(
        tx + h * Math.sin(this.orbit),
        ty + this.distance * Math.sin(this.tilt),
        tz + h * Math.cos(this.orbit),
      );
      this.look.set(tx, ty, tz);
    } else if (this.perspective === "Driver view") {
      const seat = this.player.bodyLength * 0.16;
      const height = Math.min(2.65, this.player.height * 0.87);
      this.eye.set(x + sin * seat, y + height, z - cos * seat);
      this.look.set(
        x + sin * (seat + 15),
        y + height - 0.08 + 15 * Math.tan(vehicle.rotation.x),
        z - cos * (seat + 15),
      );
    } else if (this.perspective === "Overhead") {
      this.eye.set(x, y + 33, z + 2);
      this.look.set(x, y, z - 0.8);
    } else {
      targetFov = this.followCamera.target(
        x,
        y,
        z,
        yaw,
        this.speed,
        dt,
        this.tracking,
        this.perspective === "Cinematic",
        this.eye,
        this.look,
      );
      const extra = Math.max(0, this.player.length - sedan.length);
      this.eye.x -= sin * extra * 0.9;
      this.eye.z += cos * extra * 0.9;
      this.eye.y +=
        Math.max(0, this.player.height - sedan.height) + extra * 0.23;
      this.look.y += Math.max(0, this.player.height - sedan.height) * 0.48;
    }
    const anchorY = y + Math.max(1.15, this.player.height * 0.8);
    this.cameraAnchor.set(x, anchorY, z);
    const attached = this.perspective === "Driver view";
    const adjusted =
      this.perspective !== "Free orbit" &&
      this.mouseLook.apply(this.eye, this.look, this.cameraAnchor, attached);
    const followBoom =
      this.perspective === "Chase" ||
      this.perspective === "Cinematic" ||
      (adjusted && !attached);
    this.eye.y = Math.max(
      this.eye.y,
      this.floor(this.eye.x, this.eye.z) + 0.25,
    );
    const transitioning = this.cameraBlend > 0;
    this.cameraBlend = Math.max(0, this.cameraBlend - dt);
    const smooth =
      this.tracking && (!attached || transitioning)
        ? -Math.expm1(-dt * (transitioning ? 9 : 7))
        : 1;
    camera.position.lerp(this.eye, smooth);
    // A clear target on either side of a corner can interpolate through its wall.
    // Constrain the actual presented eye after smoothing.
    if (followBoom || (transitioning && this.perspective !== "Free orbit"))
      constrainBoom(this.cameraAnchor, camera.position, this.cameraClear);
    else if (
      !this.cameraClear(camera.position.x, camera.position.y, camera.position.z)
    )
      constrainBoom(this.cameraAnchor, camera.position, this.cameraClear);
    if (followBoom && this.vegetationVisible)
      this.cameraTrunks?.constrain(this.cameraAnchor, camera.position);
    camera.position.y = Math.max(
      camera.position.y,
      this.floor(camera.position.x, camera.position.z) + 0.17,
    );
    const fov =
      camera.fov +
      (targetFov - camera.fov) * (this.tracking ? -Math.expm1(-4 * dt) : 1);
    if (Math.abs(fov - camera.fov) > 0.0001) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    this.goal.lerp(this.look, smooth);
    camera.up.copy(up);
    camera.lookAt(this.goal);
    this.tracking = true;
    this.view.draw(t);
    if (this.labelsEnabled) {
      this.updateLabels(now, x, z);
      this.positionLabels();
    }
    if (dt > 0 && Number.isFinite(dt)) {
      this.timing.push(dt * 1000);
      if (this.timing.length > 120) this.timing.shift();
    }
    if (now - this.lastSnapshot < 180) return;
    this.lastSnapshot = now;
    const frames = [...this.timing].sort((a, b) => a - b);
    this.view.focusPopulation(x, z);
    const meter = this.view.renderer.info.render;
    const progress = this.progressAt(this.routeClock);
    const upcoming = this.journey?.turns[sample(this.journey, progress).next];
    const contact = this.roadAt(x, z);
    this.onFrame({
      vehicle: {
        model: this.player.id,
        gear: gearLabel(this.player, this.speed),
        gradePercent: 100 * Math.tan(vehicle.rotation.x),
        surface: contact.surface,
        speedLimitKmh: contact.speedLimit
          ? contact.speedLimit * 3.6
          : undefined,
        trailerAngle: this.player.trailer
          ? angle(shownTrailer, yaw) / rad
          : null,
        asset: this.view.playerModel.status,
      },
      capture: this.view.captureStatus,
      preparedReady: this.view.preparedReady,
      population: this.view.populationCounts,
      at: this.local.toGeo(x, z),
      x,
      z,
      heading: (((yaw / rad) % 360) + 360) % 360,
      kmh: this.paused ? 0 : Math.abs(this.speed) * 3.6,
      agl: Math.max(0, y - this.floor(x, z)),
      distanceM: this.distanceM,
      simulationSeconds: this.elapsed,
      contact: this.contact,
      routeMissingRoad: this.routeMissingRoad,
      yieldingToTraffic: this.yieldingToTraffic,
      decision: this.diagnostics && this.playing ? this.decision : undefined,
      obstruction: this.works?.at ?? (this.playing && this.elapsed - this.obstructionSince >= 0.5
        ? this.obstruction : undefined),
      stoppingAtSign: this.stoppingAtSign,
      fps:
        1000 /
        (frames.reduce((a, b) => a + b, 0) / (frames.length || 1) || 16.7),
      medianMs: frames[Math.floor((frames.length - 1) * 0.5)] || 0,
      p99: frames[Math.max(0, Math.ceil(frames.length * 0.99) - 1)] || 0,
      lowFps: frames.length
        ? 1000 /
          (frames
            .slice(-Math.ceil(frames.length * 0.01))
            .reduce((sum, v) => sum + v, 0) /
            Math.ceil(frames.length * 0.01))
        : 0,
      stepMs,
      textures: this.view.renderer.info.memory.textures,
      skyline: this.view.skyline.status,
      p95: frames[Math.floor((frames.length - 1) * 0.95)] || 0,
      triangles: meter.triangles,
      drawCalls: meter.calls,
      objects: this.view.renderer.info.memory.geometries,
      generatedStreetInstances: this.view.generatedStreetInstances,
      guidanceArrows: this.guidance.mesh.count,
      progress,
      duration: this.duration,
      timeline: this.duration ? this.routeClock / this.duration : 0,
      traffic: traffic ? { gap: traffic.gap, phase: traffic.leadPhase } : null,
      turnMetres:
        upcoming && this.journey
          ? Math.ceil(
              this.journey.offsets[upcoming.begin_shape_index] -
                progress * this.journey.offsets.at(-1)!,
            )
          : undefined,
      maneuver: upcoming?.instruction ?? "",
    });
  };

  private positionLabels() {
    const { camera, viewport } = this.view;
    const { width: w, height: h } = viewport;
    for (const { item } of this.visibleLabels) {
      const element = this.labelElements.get(item.id);
      if (!element) continue;
      const p = this.labelPoint
        .set(item.x, item.height, item.z)
        .project(camera);
      const visible =
        p.z >= -1 && p.z <= 1 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1;
      element.style.visibility = visible ? "" : "hidden";
      if (visible)
        element.style.transform = `translate3d(${(((p.x + 1) * w) / 2).toFixed(2)}px, ${(((1 - p.y) * h) / 2).toFixed(2)}px, 0) translate(-50%, -50%)`;
    }
  }

  private updateLabels(now: number, x: number, z: number) {
    const world = this.world;
    if (!world || now - this.lastLabels < 90) return;
    const { camera, canvas, viewport } = this.view;
    const { width: w, height: h } = viewport;
    if (!w || !h) return;
    // Read UI bounds less often than the projection refresh.
    if (Math.floor(now / 500) !== Math.floor(this.lastLabels / 500)) {
      const host = canvas.getBoundingClientRect();
      this.labelBounds = Array.from(
        canvas.parentElement!.querySelectorAll(
          ".rw-top, .rw-rail, .rw-right, .rw-bottom, .rw-credits",
        ),
      ).flatMap((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width && rect.height
          ? [
              {
                kind: element.className.toString(),
                l: rect.left - host.left - 4,
                t: rect.top - host.top - 4,
                r: rect.right - host.left + 4,
                b: rect.bottom - host.top + 4,
              },
            ]
          : [];
      });
    }
    this.lastLabels = now;
    const previous = new Set(this.visibleLabels.map(({ item }) => item.id));
    for (const [id, until] of this.hiddenUntil) {
      if (until <= now) this.hiddenUntil.delete(id);
    }
    const project = (x: number, y: number, z: number): XY | null => {
      const p = this.labelPoint.set(x, y, z).project(camera);
      if (p.z < -1 || p.z > 1) return null;
      return [((p.x + 1) * w) / 2, ((1 - p.y) * h) / 2];
    };
    const candidates: ScreenPlace[] = [];
    for (const item of world.places) {
      const squared = (item.x - x) ** 2 + (item.z - z) ** 2;
      if (squared > 187 ** 2) continue;
      if (this.hiddenUntil.has(item.id)) continue;
      const distance = Math.sqrt(squared);
      const minor =
        item.kind === "food" ||
        item.kind === "cafe" ||
        item.kind === "shop" ||
        item.kind === "place";
      const retention = previous.has(item.id) ? 12 : 0;
      if (distance > (minor ? 95 : 175) + retention) continue;
      const at = project(item.x, item.height, item.z);
      if (at && at[0] >= 0 && at[0] <= w && at[1] >= 0 && at[1] <= h)
        candidates.push({ item, x: at[0], y: at[1], distance });
    }
    const score = ({ item, distance }: ScreenPlace) =>
      item.rank + (previous.has(item.id) ? 18 : 0) - distance / 6;
    candidates.sort((a, b) => score(b) - score(a));
    const labelBudget = clamp(Math.round((w * h) / 120_000), 3, 9);
    const next = declutter(
      candidates,
      w,
      h,
      labelBudget,
      this.labelBounds,
      this.routeLabels.map((point) => (point ? project(...point) : null)),
    );
    const retained = new Set(next.map(({ item }) => item.id));
    for (const id of previous) {
      if (!retained.has(id)) this.hiddenUntil.set(id, now + 320);
    }
    this.visibleLabels = next;
    if (
      retained.size !== previous.size ||
      next.some(({ item }) => !previous.has(item.id))
    )
      this.onLabels(next);
  }

  close() {
    this.works?.dispose();
    this.guidance.dispose();
    cancelAnimationFrame(this.loop);
    this.input.close();
    this.vehicleRig.dispose();
    this.view.close();
  }
}
