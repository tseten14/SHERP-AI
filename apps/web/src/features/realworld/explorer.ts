import { declutter, type ScreenPlace } from "./places";
import { Vector3 } from "three";
import { sample, type Journey } from "@/components/navigation/routes";
import { defaultTuning } from "@/components/navigation/vehicle/dynamics";
import { parkedMotion } from "@/components/navigation/vehicle/motion";
import { DrivingSurface, drivingSurfaces } from "./driving-surface";
import { gearLabel, playerProfile, sedan } from "./player-vehicle";
import {
  isPlayerChoice,
  playerChoiceClass,
  playerVehicles,
  type PlayerChoice,
  type PlayerClass,
} from "./player-vehicle";
import {
  annArbor,
  clamp,
  frame,
  validCoord,
  type Coord,
  type Mode,
  type XY,
} from "./geo";
import { intersectsTraffic } from "./mobility-contact";
import { FlightController, type FlightSpace } from "./flight";
import {
  driveStep,
  followHitch,
  trailerPose,
  trailerSurface,
  rideSurface,
  vehicleFits,
  vehiclePathClear,
} from "./ground-vehicle";
import { VehiclePresentation } from "./vehicle-presentation";
import { CameraTrunks, FollowCamera, constrainBoom } from "./follow-camera";
import { SceneInput } from "./scene-input";
import { SimulationClock } from "./simulation-clock";
import { Physics, roadSpawn } from "./physics";
import { SceneView, type Layers, type Quality } from "./render";
import { clipRoute, nextWindow } from "./streaming";
import { leadStopScenario } from "./traffic-scenario";
import { routeProfile } from "./route-profile";
import { projectedPath } from "./trajectory";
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
  at: Coord;
  x: number;
  z: number;
  heading: number;
  kmh: number;
  agl: number;
  distanceM: number;
  verticalSpeed: number;
  flightStatus: string;
  contact: boolean;
  waypointsRemaining: number;
  progress: number;
  timeline: number;
  duration: number;
  traffic: { gap: number | null; phase: string } | null;
  maneuver: string;
  trajectory: XY[];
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
};
const defaultCamera: Partial<Record<Mode, string>> = {
  Overview: "Orbit",
  Drone: "Follow",
  Drive: "Chase",
  Navigate: "Chase",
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
  private readonly vehicleRig: VehiclePresentation;
  private routedSteer = 0;
  private routedAcceleration = 0;
  private routeSignal = 0;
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
  private mode: Mode = "Navigate";
  private player = sedan;
  private trailerYaw = 0;
  private previousTrailerYaw = 0;
  private roads = new DrivingSurface([]);
  private weatherGrip = 1;
  private readonly driveSpace: FlightSpace = {
    contains: (x, z) => this.inWorld(x, z),
    blocked: (x, z, b, t, r) =>
      this.bodyBlocked(x, z, b, t, r) ||
      this.roads.intersectsDeck(x, z, this.floor(x, z), b + 0.35, t, r),
    ground: (x, z) =>
      this.roads.hasDecks ? this.roadAt(x, z).height : this.floor(x, z),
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
  private pitch = 0;
  private perspective:
    "Chase" | "Overhead" | "Driver view" | "Cinematic" | "Free orbit" = "Chase";
  private paused = false;
  private contact = false;
  private distanceM = 0;
  private flight = new FlightController();
  private flightPlan: Coord[] = [];
  private pilotView = false;
  private space: FlightSpace = {
    ground: (x, z) => this.floor(x, z),
    contains: (x, z) => this.inWorld(x, z),
    blocked: (x, z, b, t, r) =>
      this.bodyBlocked(x, z, b, t, r) ||
      this.roads.intersectsDeck(x, z, this.floor(x, z), b, t, r),
  };
  private bodyBlocked(x: number, z: number, b: number, t: number, r: number) {
    return (
      this.physics.blocked(x, z, b, t, r) ||
      intersectsTraffic(
        this.view.trafficActors,
        x,
        z,
        b,
        t,
        r,
        this.space.ground,
      )
    );
  }
  private speed = 0;
  private drivetrain = { ...parkedMotion };
  private journey?: Journey;
  private profile: ReturnType<typeof routeProfile> = null;
  private routeClock = 0;
  private traffic: ReturnType<typeof leadStopScenario> = null;
  private get duration() {
    return (
      this.traffic?.duration ??
      this.profile?.duration ??
      this.journey?.seconds ??
      0
    );
  }
  private progressAt(time: number) {
    return (
      this.traffic?.at(time).progress ??
      this.profile?.at(time).progress ??
      (this.duration ? clamp(time / this.duration, 0, 1) : 0)
    );
  }
  private rate = 1;
  private movementRate = 1;
  private movementTuning = defaultTuning;
  private playing = false;
  private graphics: Quality = "Balanced";
  private details = true;
  private dusk = false;
  private tracking = false;
  private cameraTrunks?: CameraTrunks;
  private vegetationVisible = true;
  private readonly followCamera = new FollowCamera();
  private readonly cameraAnchor = new Vector3();
  private readonly cameraClear = (x: number, y: number, z: number) =>
    y > this.floor(x, z) + 0.18 &&
    !this.physics.blocked(x, z, y - 0.16, y + 0.16, 0.22) &&
    !this.roads.intersectsDeck(x, z, this.floor(x, z), y - 0.12, y + 0.12, 0.2);
  private cameraBlend = 0;
  private goal = new Vector3();
  private eye = new Vector3();
  private look = new Vector3();
  private labelPoint = new Vector3();
  private lastLabels = 0;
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
  private waitingStart?: Coord;
  private lastPrefetch = 0;
  private routeLabels: ([number, number, number] | null)[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    private readonly onFrame: (value: Snapshot) => void,
    private readonly onCamera: (value: string) => void,
    private readonly onLabels: (value: ScreenPlace[]) => void,
    private readonly requestWindow: (
      at: Coord,
      radius: World["radius"],
    ) => void,
  ) {
    this.view = new SceneView(canvas);
    this.vehicleRig = new VehiclePresentation(
      this.view.vehicle,
      this.view.scene,
    );
    this.input = new SceneInput(canvas, {
      acceptsKeys: () => this.active && this.mode !== "Overview",
      reset: () => this.reset(),
      camera: () => this.cycleCamera(),
      onVisibility: () => {
        this.last = 0;
        this.clock.reset();
        this.previous = { ...this.pose };
      },
      drag: (dx, dy, pan) => {
        if (this.mode === "Overview" || this.perspective === "Free orbit") {
          if (pan) {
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
        } else if (this.mode === "Drone") {
          this.pose.yaw += dx * 0.004;
          this.previous.yaw = this.pose.yaw;
          this.pitch = clamp(this.pitch - dy * 0.0038, -1.4, 1.4);
        }
      },
      flightKeys: () => this.mode === "Drone",
      zoom: (delta) => {
        if (this.mode !== "Overview" && this.perspective !== "Free orbit")
          return false;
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

  setWorld(world: World) {
    this.visibleLabels = [];
    this.hiddenUntil.clear();
    this.onLabels([]);
    this.world = world;
    this.local = frame(world.center);
    this.physics = new Physics(world.colliders);
    this.roads = drivingSurfaces(world.roads, (x, z) =>
      surfaceAt(world.grid, x, z),
    );
    this.cameraTrunks = new CameraTrunks(world.trees, this.space.ground);
    this.target = [0, 0];
    this.distance = world.radius * 1.36;
    this.view.setWorld(world);
    this.setJourney(undefined);
    this.reset();
    this.applyGraphics();
  }

  streamWorld(world: World) {
    if (!this.world || this.mode === "Overview") return false;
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
      this.physics = new Physics(world.colliders);
      this.roads = drivingSurfaces(world.roads, (x, z) =>
        surfaceAt(world.grid, x, z),
      );
      this.cameraTrunks = new CameraTrunks(world.trees, this.space.ground);
      this.view.setWorld(world);
      this.seekRoute(this.duration ? this.routeClock / this.duration : 0);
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
      this.pose = rebase(this.pose);
      this.previous = rebase(this.previous);
      this.target = local.toLocal(this.local.toGeo(...this.target));
      this.view.camera.position.add(shift);
      this.goal.add(shift);
      this.world = world;
      this.local = local;
      this.physics = new Physics(world.colliders);
      this.roads = drivingSurfaces(world.roads, (x, z) =>
        surfaceAt(world.grid, x, z),
      );
      this.cameraTrunks = new CameraTrunks(world.trees, this.space.ground);
      this.view.setWorld(world, shift);
    }
    this.drawJourney();
    this.applyGraphics();
    return true;
  }

  private prefetch(now: number) {
    if (
      !this.world ||
      this.mode === "Overview" ||
      now - this.lastPrefetch < 350
    )
      return;
    this.lastPrefetch = now;
    if (this.waitingStart) {
      this.requestWindow(this.waitingStart, this.world.radius);
      return;
    }
    const { x, z, yaw } = this.pose,
      radius = this.world.radius;
    let ahead: XY;
    if (this.mode === "Navigate") {
      if (!this.journey || !this.playing || this.routeClock >= this.duration)
        return;
      const lookahead = Math.min(
        12,
        (radius / Math.max(1, this.speed * this.rate)) * 0.5,
      );
      ahead = this.local.toLocal(
        sample(
          this.journey,
          this.progressAt(this.routeClock + lookahead * this.rate),
        ).at,
      );
    } else {
      const waypoint =
        this.flightPlan[0] && this.local.toLocal(this.flightPlan[0]);
      const dx = waypoint ? waypoint[0] - x : x - this.previous.x,
        dz = waypoint ? waypoint[1] - z : z - this.previous.z;
      const step = Math.hypot(dx, dz);
      const throttle =
        +this.pressed("KeyW", "ArrowUp") - +this.pressed("KeyS", "ArrowDown");
      const sideways =
        this.mode === "Drive"
          ? 0
          : +this.pressed("KeyD", "ArrowRight") -
            +this.pressed("KeyA", "ArrowLeft");
      if (step < 0.001 && !throttle && !sideways) return;
      const scale = Math.min(
        radius * 0.72,
        Math.max(radius * 0.38, Math.abs(this.speed) * 8),
      );
      ahead =
        step >= 0.001
          ? [x + (dx / step) * scale, z + (dz / step) * scale]
          : [
              x + (Math.sin(yaw) * throttle + Math.cos(yaw) * sideways) * scale,
              z +
                (-Math.cos(yaw) * throttle + Math.sin(yaw) * sideways) * scale,
            ];
    }
    const next = nextWindow([x, z], ahead, radius);
    if (next) this.requestWindow(this.local.toGeo(...next), radius);
  }

  private applyGraphics() {
    this.view.settings(
      this.graphics,
      this.details,
      this.dusk,
      this.mode,
      this.world?.radius ?? 500,
    );
  }

  settings(graphics: Quality, details: boolean, dusk: boolean) {
    this.graphics = graphics;
    this.details = details;
    this.dusk = dusk;
    this.applyGraphics();
  }

  setEnvironment(
    weather: "clear" | "overcast" | "rain" | "snow",
    hour: number,
    perception: boolean,
    dayOfYear = 172,
  ) {
    this.weatherGrip =
      weather === "snow" ? 0.42 : weather === "rain" ? 0.73 : 1;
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

  setPaused(paused: boolean) {
    this.paused = paused;
    this.clock.reset();
    this.previous = { ...this.pose };
    this.input.clear();
  }

  setFlightPlan(points: Coord[]) {
    this.flightPlan =
      this.mode === "Drone"
        ? points.filter(validCoord).map(([lon, lat]) => [lon, lat])
        : [];
    this.flight.verticalMode = "manual";
  }

  landDrone() {
    if (this.mode !== "Drone") return;
    this.flightPlan = [];
    this.flight.verticalMode = "landing";
  }

  takeoffDrone() {
    if (this.mode !== "Drone") return;
    this.flightPlan = [];
    this.flight.takeoff(this.pose.y);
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
    if (!playerVehicles.some((v) => v.id === id)) return;
    if (this.player.id === playerClass) {
      this.view.playerModel.select(playerClass);
      return;
    }
    this.player = playerProfile(playerClass);
    this.trailerYaw = this.previousTrailerYaw = this.pose.yaw;
    this.drivetrain = { ...parkedMotion };
    this.speed = 0;
    if (
      this.world &&
      this.mode === "Drive" &&
      !vehicleFits(
        this.driveSpace,
        this.pose.x,
        this.pose.z,
        this.pose.yaw,
        this.player,
      )
    ) {
      const spawn = this.safeSpawn([this.pose.x, this.pose.z]);
      const [x, z] = spawn.at;
      this.pose = {
        x,
        z,
        y: this.spawnGround(x, z, spawn.yaw),
        yaw: spawn.yaw,
      };
      this.previous = { ...this.pose };
      this.trailerYaw = this.previousTrailerYaw = spawn.yaw;
      this.tracking = false;
    }
    this.view.playerModel.select(playerClass);
  }

  setMode(mode: Mode) {
    if ((mode as string) === "Walk") mode = "Drive";
    if (this.mode === mode) return;
    const playbackChanged = this.mode === "Navigate" || mode === "Navigate";
    const at: XY = [this.pose.x, this.pose.z];
    this.mode = mode;
    if (playbackChanged) this.drawJourney();
    this.flightPlan = [];
    this.pilotView = false;
    this.distanceM = 0;
    this.contact = false;
    this.waitingStart = undefined;
    this.perspective = "Chase";
    this.input.clear();
    this.pitch = mode === "Drone" ? -0.24 : 0;
    this.playing = false;
    this.onCamera(defaultCamera[mode] ?? "Chase");
    if (mode === "Overview") {
      this.target = at;
      this.pose = this.previous = { ...this.pose, y: this.floor(...at) };
      this.speed = 0;
    } else {
      this.reset(at);
    }
    this.applyGraphics();
  }

  setJourney(journey: Journey | undefined, leadStop = false) {
    this.journey = journey;
    this.traffic =
      journey && leadStop
        ? leadStopScenario(journey.offsets.at(-1)!, journey.seconds)
        : null;
    this.profile = journey && !this.traffic ? routeProfile(journey) : null;
    this.routeClock = 0;
    this.playing = false;
    this.waitingStart = undefined;
    this.drawJourney();
    if (this.mode === "Navigate") this.reset();
  }

  private drawJourney() {
    if (!this.world) return;
    const points = this.journey?.points ?? [];
    this.view.setRoute(this.world, points, this.mode === "Navigate");
    this.routeLabels = clipRoute(
      points.map(this.local.toLocal),
      this.world.radius,
    ).flatMap((chunk, index) => [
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
    if (this.mode !== "Navigate" || !this.journey) return;
    this.routeClock = clamp(fraction, 0, 1) * this.duration;
    const progress = this.progressAt(this.routeClock);
    this.speed = 0;
    this.tracking = false;
    const point = sample(this.journey, progress);
    const [x, z] = this.local.toLocal(point.at);
    this.waitingStart = this.inWorld(x, z) ? undefined : point.at;
    if (this.waitingStart) return;
    this.pose = {
      x,
      z,
      y: this.spawnGround(x, z, point.bearing * rad),
      yaw: point.bearing * rad,
    };
    this.trailerYaw = this.previousTrailerYaw = this.pose.yaw;
    this.previous = { ...this.pose };
  }

  setPlayback(playing: boolean, rate: number) {
    this.playing = playing;
    this.rate = rate;
  }

  setMovementRate(rate: number) {
    this.movementRate = rate;
    this.movementTuning = {
      ...defaultTuning,
      acceleration: defaultTuning.acceleration * rate,
      braking: defaultTuning.braking * rate,
    };
  }

  touch(code: string, enabled: boolean) {
    this.input.touch(code, enabled);
  }

  showValidation(layer: import("./spatial-diagnostics").ValidationLayer) {
    this.view.showValidation(this.world, layer);
  }

  setSceneOverlays(visible: boolean) {
    this.view.setSceneOverlays(visible);
  }

  setCameraRig(height: number, angle: number) {
    this.followCamera.configure(height, angle);
  }

  setCamera(name: string) {
    if (this.mode === "Drone") {
      if (name !== "Follow" && name !== "Pilot view") return;
      this.pilotView = name === "Pilot view";
    } else if (this.mode === "Drive" || this.mode === "Navigate") {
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
    } else return;
    this.cameraBlend = 0.55;
    this.onCamera(name);
  }

  cycleCamera() {
    if (this.mode === "Drone") {
      this.setCamera(this.pilotView ? "Follow" : "Pilot view");
      return;
    }
    if (this.mode !== "Drive" && this.mode !== "Navigate") return;
    this.setCamera(
      this.perspective === "Chase"
        ? "Overhead"
        : this.perspective === "Overhead"
          ? "Driver view"
          : "Chase",
    );
  }

  recenter() {
    if (this.mode === "Overview") {
      this.target = [0, 0];
      this.orbit = 0.48;
      this.tilt = 0.68;
      this.distance = (this.world?.radius ?? 500) * 1.36;
    } else {
      this.pitch = 0;
      this.tracking = false;
    }
  }

  reset(start: XY = [0, 0]) {
    if (this.mode === "Overview") this.recenter();
    this.clock.reset();
    this.distanceM = 0;
    this.contact = false;
    this.flight = new FlightController();
    this.flightPlan = [];
    this.speed = 0;
    this.routedSteer = this.routedAcceleration = this.routeSignal = 0;
    this.drivetrain = { ...parkedMotion };
    this.routeClock = 0;
    this.tracking = false;
    if (this.mode === "Navigate" && this.journey) {
      this.seekRoute(0);
      return;
    }
    const driving = this.mode === "Drive" || this.mode === "Navigate";
    const spawn = driving ? this.safeSpawn(start) : { at: start, yaw: 0.45 };
    const [x, z] = spawn.at;
    this.waitingStart = undefined;
    const ground = this.floor(x, z);
    const y =
      this.mode === "Drone"
        ? this.physics.clearSpawnHeight(x, z, ground + 26)
        : ground;
    this.pose = {
      x,
      y:
        driving
          ? rideSurface(
              x,
              z,
              spawn.yaw,
              (px, pz) => this.spawnGround(px, pz, spawn.yaw),
              this.player,
            ).height
          : y,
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

  private floor(x: number, z: number) {
    return this.world ? surfaceAt(this.world.grid, x, z) : 0;
  }
  private inWorld(x: number, z: number) {
    return Math.max(Math.abs(x), Math.abs(z)) < (this.world?.radius ?? 0) - 1;
  }
  private pressed(...keys: string[]) {
    return keys.some((key) => this.input.has(key));
  }

  private tick = (dt: number) => {
    if (!this.world || this.paused) return;
    this.elapsed += dt;
    const driving = this.mode === "Drive" || this.mode === "Navigate";
    const trailer =
      driving && this.player.trailer
        ? trailerPose(
            this.player,
            this.pose.x,
            this.pose.z,
            this.pose.yaw,
            this.trailerYaw,
          )
        : null;
    this.view.stepTraffic(
      dt,
      this.mode === "Overview"
        ? undefined
        : {
            trailer: trailer
              ? {
                  ...trailer,
                  halfSegment: (trailer.length - this.player.width) / 2,
                  radius: this.player.width / 2,
                  deck:
                    this.driveSpace.ground(trailer.x, trailer.z) -
                    this.floor(trailer.x, trailer.z),
                }
              : undefined,
            x: this.pose.x,
            z: this.pose.z,
            yaw: this.pose.yaw,
            deck: this.pose.y - this.floor(this.pose.x, this.pose.z),
            halfSegment: driving
              ? Math.max(0, (this.player.bodyLength - this.player.width) / 2)
              : 0,
            radius: driving
              ? this.player.width / 2
              : this.mode === "Drone"
                ? 0.59
                : 0.33,
          },
    );
    if (this.mode === "Overview") return;
    this.previous = { ...this.pose };
    this.previousTrailerYaw = this.trailerYaw;
    this.contact = false;
    if (this.mode === "Navigate") {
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
      const nextClock = Math.min(
        this.duration,
        this.routeClock + dt * this.rate,
      );
      const step = this.traffic?.at(nextClock) ?? this.profile?.at(nextClock);
      const r = sample(route, step?.progress ?? nextClock / route.seconds);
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
        this.contact = true;
        this.speed = 0;
        return;
      }
      this.trailerYaw = trailer;
      this.distanceM += Math.hypot(x - this.pose.x, z - this.pose.z);
      this.routeClock = nextClock;
      const priorSpeed = this.speed;
      this.speed = step?.speed ?? route.offsets.at(-1)! / route.seconds;
      this.routedAcceleration = clamp(
        (this.speed - priorSpeed) / (dt * this.rate),
        -8,
        5,
      );
      const distance = Math.hypot(x - this.pose.x, z - this.pose.z);
      this.routedSteer =
        distance > 0.001
          ? clamp(
              Math.atan(
                (this.player.wheelbase *
                  angle(this.pose.yaw, r.bearing * rad)) /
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
        y: rideSurface(
          x,
          z,
          r.bearing * rad,
          this.driveSpace.ground,
          this.player,
        ).height,
        z,
        yaw: r.bearing * rad,
      };
      return;
    }
    const { x, y, z } = this.pose;
    const forward =
      +this.pressed("KeyW", "ArrowUp") - +this.pressed("KeyS", "ArrowDown");
    const turn =
      +this.pressed("KeyD", "ArrowRight") - +this.pressed("KeyA", "ArrowLeft");
    if (this.mode === "Drive") {
      const result = driveStep(
        this.pose,
        this.drivetrain,
        {
          throttle: forward,
          steering: turn,
          brake: this.pressed("Space"),
          limit: Math.min(this.player.topSpeed, 15.65 * this.movementRate),
          signal: turn,
        },
        this.movementTuning,
        this.driveSpace,
        dt,
        this.player,
        this.weatherGrip * this.roadAt(x, z).grip,
        this.trailerYaw,
      );
      this.pose = result.pose;
      this.trailerYaw = result.trailerYaw;
      this.drivetrain = result.motion;
      this.contact = result.contact;
      this.speed = result.motion.speed;
    } else if (this.mode === "Drone") {
      const climb =
        +this.pressed("Space", "KeyE") - +this.pressed("KeyQ", "Tab");
      const yawInput = +this.pressed("KeyX") - +this.pressed("KeyZ");
      if (forward || turn || climb || yawInput) {
        this.flightPlan = [];
        this.flight.verticalMode = "manual";
      }
      const waypoint =
        this.flightPlan[0] && this.local.toLocal(this.flightPlan[0]);
      const rate =
        (this.pressed("ShiftLeft", "ShiftRight") ? 28 : 13) * this.movementRate;
      this.pose = this.flight.step(
        this.pose,
        {
          forward,
          right: turn,
          yaw: yawInput,
          climb,
          speed: rate,
          climbSpeed: 8 * this.movementRate,
        },
        this.space,
        dt,
        waypoint,
      );
      this.speed = Math.hypot(this.pose.x - x, this.pose.z - z) / dt;
      this.contact = this.flight.contact;
      if (
        waypoint &&
        Math.hypot(waypoint[0] - this.pose.x, waypoint[1] - this.pose.z) <
          0.45 &&
        this.speed < 1
      )
        this.flightPlan.shift();
    }
    this.distanceM += Math.hypot(
      this.pose.x - x,
      this.pose.y - y,
      this.pose.z - z,
    );
  };

  private animate = (now: number) => {
    this.loop = requestAnimationFrame(this.animate);
    const dt = this.last ? (now - this.last) / 1000 : 1 / 60;
    this.last = now;
    if (!this.world || document.hidden) return;
    const stepStart = performance.now();
    const t = this.paused ? 1 : this.clock.advance(dt, this.tick);
    const stepMs = performance.now() - stepStart;
    this.prefetch(now);
    const x = blend(this.previous.x, this.pose.x, t),
      y = blend(this.previous.y, this.pose.y, t),
      z = blend(this.previous.z, this.pose.z, t);
    const yaw = this.previous.yaw + angle(this.previous.yaw, this.pose.yaw) * t;
    const { camera, vehicle, drone } = this.view;
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    const driving = this.mode === "Drive" || this.mode === "Navigate";
    vehicle.visible = driving && this.perspective !== "Driver view";
    vehicle.position.set(x, y + 0.075, z);
    if (driving) {
      const surface = rideSurface(
        x,
        z,
        yaw,
        this.driveSpace.ground,
        this.player,
      );
      vehicle.rotation.set(surface.pitch, -yaw, surface.roll, "YXZ");
    }
    drone.visible = this.mode === "Drone" && !this.pilotView;
    if (this.mode === "Drone") {
      drone.position.set(x, y, z);
      drone.rotation.set(this.flight.pitch, -yaw, this.flight.roll, "YXZ");
    }
    const traffic =
      this.mode === "Navigate" && !this.waitingStart
        ? this.traffic?.at(this.routeClock)
        : undefined;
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
    const travel =
      this.mode === "Navigate" && this.journey
        ? this.progressAt(this.routeClock) * this.journey.offsets.at(-1)!
        : this.drivetrain.travel;
    const routed = this.mode === "Navigate";
    const steer = routed ? this.routedSteer : this.drivetrain.steering;
    this.vehicleRig.update(
      driving,
      x,
      y,
      z,
      yaw,
      vehicle.rotation.x,
      this.paused ? 0 : dt,
      this.speed,
      routed ? this.routedAcceleration : this.drivetrain.acceleration,
      steer,
      routed ? this.speed < 0.1 : this.drivetrain.braking,
      routed ? this.routeSignal : this.drivetrain.signal,
      this.elapsed,
      this.player,
    );
    this.view.animateActors(steer, travel, this.elapsed * 1000);
    const shownTrailer =
      this.previousTrailerYaw +
      angle(this.previousTrailerYaw, this.trailerYaw) * t;
    this.view.playerModel.animate(
      steer,
      travel,
      angle(shownTrailer, yaw),
      routed ? this.routedAcceleration : this.drivetrain.acceleration,
      this.speed,
      this.player,
      this.paused ? 0 : dt,
      routed ? this.speed < 0.1 : this.drivetrain.braking,
      driving && this.player.trailer
        ? trailerSurface(
            this.player,
            x,
            z,
            yaw,
            shownTrailer,
            this.driveSpace.ground,
          )
        : null,
      routed ? this.routeSignal : this.drivetrain.signal,
      this.elapsed,
      this.vehicleRig.night,
    );
    let targetFov = 48;
    this.view.positionVehicleContact(y, this.player);
    if (
      this.mode === "Overview" ||
      (driving && this.perspective === "Free orbit")
    ) {
      const [tx, tz] = this.target,
        ty = this.floor(tx, tz);
      const h = this.distance * Math.cos(this.tilt);
      this.eye.set(
        tx + h * Math.sin(this.orbit),
        ty + this.distance * Math.sin(this.tilt),
        tz + h * Math.cos(this.orbit),
      );
      this.look.set(tx, ty, tz);
    } else if (driving && this.perspective === "Driver view") {
      const seat =
          this.player.bodyLength * (this.player.id === "bus" ? 0.39 : 0.16),
        height = Math.min(2.65, this.player.height * 0.87);
      this.eye.set(x + sin * seat, y + height, z - cos * seat);
      this.look.set(
        x + sin * (seat + 15),
        y + height - 0.08 + 15 * Math.tan(vehicle.rotation.x),
        z - cos * (seat + 15),
      );
    } else if (driving && this.perspective === "Overhead") {
      this.eye.set(x, y + 33, z + 2);
      this.look.set(x, y, z - 0.8);
    } else if (driving) {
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
    } else if (this.mode === "Drone" && this.pilotView) {
      this.eye.set(x + sin * 0.32, y + 0.12, z - cos * 0.32);
      this.look.set(
        this.eye.x + sin * Math.cos(this.pitch) * 10,
        this.eye.y + Math.sin(this.pitch) * 10,
        this.eye.z - cos * Math.cos(this.pitch) * 10,
      );
    } else if (this.mode === "Drone") {
      this.eye.set(x - sin * 4, y + 2.2, z + cos * 4);
      this.look.set(x + sin * 7, y + 1.6 + this.pitch * 5, z - cos * 7);
    } else {
      this.eye.set(x + 90, y + 105, z + 115);
      this.look.set(x, y, z);
    }
    const followBoom =
      (driving &&
        (this.perspective === "Chase" || this.perspective === "Cinematic")) ||
      (this.mode === "Drone" && !this.pilotView);
    const anchorY =
      y +
      (this.mode === "Drone" ? 0.18 : Math.max(1.15, this.player.height * 0.8));
    this.cameraAnchor.set(x, anchorY, z);
    this.eye.y = Math.max(
      this.eye.y,
      this.floor(this.eye.x, this.eye.z) + 0.25,
    );
    const attached =
      (driving && this.perspective === "Driver view") ||
      (this.mode === "Drone" && this.pilotView);
    const transitioning = this.cameraBlend > 0;
    this.cameraBlend = Math.max(0, this.cameraBlend - dt);
    const smooth =
      this.tracking && (!attached || transitioning)
        ? -Math.expm1(
            -dt *
              (transitioning
                ? 9
                : this.mode === "Overview"
                  ? 12
                  : driving
                    ? 7
                    : 19),
          )
        : 1;
    camera.position.lerp(this.eye, smooth);
    // A clear target on either side of a corner can interpolate through its wall.
    // Constrain the actual presented eye after smoothing.
    if (
      followBoom ||
      (transitioning &&
        this.mode !== "Overview" &&
        this.perspective !== "Free orbit")
    )
      constrainBoom(this.cameraAnchor, camera.position, this.cameraClear);
    else if (
      this.mode !== "Overview" &&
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
    this.updateLabels(now, x, z);
    this.positionLabels();
    if (dt > 0 && Number.isFinite(dt)) {
      this.timing.push(dt * 1000);
      if (this.timing.length > 120) this.timing.shift();
    }
    if (now - this.lastSnapshot < 180) return;
    this.lastSnapshot = now;
    const frames = [...this.timing].sort((a, b) => a - b);
    const [mx, mz] = this.mode === "Overview" ? this.target : [x, z];
    this.view.focusPopulation(mx, mz);
    const meter = this.view.renderer.info.render;
    const progress = this.progressAt(this.routeClock);
    const upcoming = this.journey?.turns[sample(this.journey, progress).next];
    const contact = driving ? this.roadAt(x, z) : undefined;
    this.onFrame({
      vehicle: driving
        ? {
            model: this.player.id,
            gear: gearLabel(this.player, this.speed),
            gradePercent: 100 * Math.tan(vehicle.rotation.x),
            surface: contact!.surface,
            speedLimitKmh: contact!.speedLimit
              ? contact!.speedLimit * 3.6
              : undefined,
            trailerAngle: this.player.trailer
              ? angle(shownTrailer, yaw) / rad
              : null,
            asset: this.view.playerModel.status,
          }
        : undefined,
      capture: this.view.captureStatus,
      population: this.view.populationCounts,
      trajectory:
        this.mode === "Drive"
          ? projectedPath(
              [mx, mz],
              yaw,
              this.speed,
              this.drivetrain.steering,
              this.player.wheelbase,
            )
          : [],
      at: this.local.toGeo(mx, mz),
      x: mx,
      z: mz,
      heading:
        ((((this.mode === "Overview" ? -this.orbit : yaw) / rad) % 360) + 360) %
        360,
      kmh:
        this.mode === "Overview" || this.paused
          ? 0
          : Math.abs(this.speed) * 3.6,
      agl: Math.max(0, y - this.floor(x, z)),
      distanceM: this.distanceM,
      verticalSpeed: this.paused ? 0 : this.flight.vy,
      flightStatus: this.paused
        ? "Paused"
        : this.flight.grounded
          ? "Landed"
          : this.contact
            ? "Obstacle"
            : this.flight.verticalMode === "landing"
              ? "Landing"
              : this.flight.verticalMode === "takeoff"
                ? "Taking off"
                : this.flightPlan.length
                  ? "Waypoint flight"
                  : Math.abs(this.flight.vy) + this.speed > 0.15
                    ? "Flying"
                    : "Hover",
      contact: this.contact,
      waypointsRemaining: this.flightPlan.length,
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
      progress,
      duration: this.duration,
      timeline: this.duration ? this.routeClock / this.duration : 0,
      traffic: traffic ? { gap: traffic.gap, phase: traffic.leadPhase } : null,
      maneuver: upcoming?.instruction ?? "",
    });
  };

  private positionLabels() {
    const { camera, canvas } = this.view;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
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
    const { camera, canvas } = this.view;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    // Read UI bounds less often than the projection refresh.
    if (Math.floor(now / 500) !== Math.floor(this.lastLabels / 500)) {
      this.labelBounds = Array.from(
        canvas.parentElement!.querySelectorAll(
          ".rw-top, .rw-rail, .rw-right, .rw-bottom, .rw-touch, .rw-credits",
        ),
      ).flatMap((element) => {
        const rect = element.getBoundingClientRect(),
          host = canvas.getBoundingClientRect();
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
    const driving = this.mode === "Drive" || this.mode === "Navigate";
    const previous = new Set(this.visibleLabels.map(({ item }) => item.id));
    for (const [id, until] of this.hiddenUntil) {
      if (until <= now) this.hiddenUntil.delete(id);
    }
    const [fx, fz] = this.mode === "Overview" ? this.target : [x, z];
    const range =
      this.mode === "Overview"
        ? this.distance < 300
          ? 210
          : this.distance < 540
            ? 115
            : 0
        : driving
          ? 95
          : 155;
    const project = (x: number, y: number, z: number): XY | null => {
      const p = this.labelPoint.set(x, y, z).project(camera);
      if (p.z < -1 || p.z > 1) return null;
      return [((p.x + 1) * w) / 2, ((1 - p.y) * h) / 2];
    };
    const candidates: ScreenPlace[] = [];
    for (const item of world.places) {
      if (driving && this.hiddenUntil.has(item.id)) continue;
      const distance = Math.hypot(item.x - fx, item.z - fz);
      const minor =
        item.kind === "food" ||
        item.kind === "cafe" ||
        item.kind === "shop" ||
        item.kind === "place";
      const retention = driving && previous.has(item.id) ? 12 : 0;
      if (
        minor
          ? distance > range + retention || !range
          : distance >
            (driving ? 175 : Math.max(230, this.distance * 0.75)) + retention
      )
        continue;
      const at = project(item.x, item.height, item.z);
      if (at && at[0] >= 0 && at[0] <= w && at[1] >= 0 && at[1] <= h)
        candidates.push({ item, x: at[0], y: at[1], distance });
    }
    const score = ({ item, distance }: ScreenPlace) =>
      item.rank +
      (driving && previous.has(item.id) ? 18 : 0) +
      (item.kind === "street" && this.mode === "Overview" ? 16 : 0) -
      distance / (range ? 6 : 22);
    candidates.sort((a, b) => score(b) - score(a));
    // Reserve more of the scene for the road while the vehicle is moving.
    const labelArea = driving ? 120_000 : 78_000;
    const labelBudget = clamp(
      Math.round((w * h) / labelArea),
      3,
      driving ? 9 : 18,
    );
    const next = declutter(
      candidates,
      w,
      h,
      labelBudget,
      this.labelBounds,
      this.routeLabels.map((point) => (point ? project(...point) : null)),
    );
    const retained = new Set(next.map(({ item }) => item.id));
    if (driving)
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
    cancelAnimationFrame(this.loop);
    this.input.close();
    this.vehicleRig.dispose();
    this.view.close();
  }
}
