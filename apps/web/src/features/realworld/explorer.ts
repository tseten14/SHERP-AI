import { declutter, type ScreenPlace } from "./places";
import { Vector3 } from "three";
import { sample, type Journey } from "@/components/navigation/routes";
import {
  defaultTuning,
  FixedClock,
  updateVehicle,
} from "@/components/navigation/vehicle/dynamics";
import { parkedMotion } from "@/components/navigation/vehicle/motion";
import { wheelbase } from "@/components/navigation/vehicle/model";
import { clamp, frame, type Coord, type Mode, type XY } from "./geo";
import { Physics, roadSpawn } from "./physics";
import { SceneView, type Layers, type Quality } from "./render";
import { clipRoute, nextWindow } from "./streaming";
import { leadStopScenario } from "./traffic-scenario";
import { projectedPath } from "./trajectory";
import { surfaceAt } from "./terrain";
import type { World } from "./world.worker";

export type Snapshot = {
  at: Coord;
  x: number;
  z: number;
  heading: number;
  kmh: number;
  agl: number;
  progress: number;
  timeline: number;
  duration: number;
  traffic: { gap: number | null; phase: string } | null;
  maneuver: string;
  trajectory: XY[];
  fps: number;
  p95: number;
  triangles: number;
  drawCalls: number;
  objects: number;
};
const defaultCamera: Record<Mode, string> = {
  Overview: "Orbit",
  Drone: "Follow",
  Walk: "Follow",
  Drive: "Chase",
  Navigate: "Chase",
};
const controls = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowLeft",
  "ArrowDown",
  "ArrowRight",
  "Space",
  "ShiftLeft",
  "ShiftRight",
  "KeyQ",
  "KeyE",
  "KeyR",
  "KeyC",
]);
const up = new Vector3(0, 1, 0);
const rad = Math.PI / 180;
type Pose = { x: number; y: number; z: number; yaw: number };
const zero = { x: 0, y: 0, z: 0, yaw: 0 };
const blend = (a: number, b: number, t: number) => a + (b - a) * t;
const angle = (a: number, b: number) =>
  Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class Explorer {
  private readonly view: SceneView;
  private readonly clock = new FixedClock();
  private readonly input = new Set<string>();
  private readonly hooks = new AbortController();
  private loop = 0;
  private active = true;
  private last = 0;
  private lastSnapshot = 0;
  private readonly timing: number[] = [];
  private world?: World;
  private local = frame([0, 0]);
  private physics = new Physics([]);
  private mode: Mode = "Overview";
  private pose: Pose = { ...zero };
  private previous: Pose = { ...zero };
  private target: XY = [0, 0];
  private orbit = 0.48;
  private tilt = 0.68;
  private distance = 400;
  private pitch = 0;
  private perspective: "Chase" | "Overhead" | "Driver view" = "Chase";
  private jump = 0;
  private speed = 0;
  private drivetrain = { ...parkedMotion };
  private journey?: Journey;
  private routeClock = 0;
  private traffic: ReturnType<typeof leadStopScenario> = null;
  private get duration() {
    return this.traffic?.duration ?? this.journey?.seconds ?? 0;
  }
  private progressAt(time: number) {
    return (
      this.traffic?.at(time).progress ??
      (this.duration ? clamp(time / this.duration, 0, 1) : 0)
    );
  }
  private walkFrame?: XY;
  private rate = 1;
  private movementRate = 1;
  private movementTuning = defaultTuning;
  private playing = false;
  private drag?: { x: number; y: number; id: number; pan: boolean };
  private graphics: Quality = "Balanced";
  private details = true;
  private dusk = false;
  private tracking = false;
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
    const signal = this.hooks.signal;
    const keydown = (e: KeyboardEvent) => {
      if (
        !this.active ||
        !controls.has(e.code) ||
        this.mode === "Overview" ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,select,textarea,button,[contenteditable]"))
      )
        return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      if (e.code === "KeyR" && !e.repeat) this.reset();
      if (e.code === "KeyC" && !e.repeat) this.cycleCamera();
      this.input.add(e.code);
    };
    window.addEventListener("keydown", keydown, { signal });
    window.addEventListener("keyup", (e) => this.input.delete(e.code), {
      signal,
    });
    window.addEventListener("blur", () => this.input.clear(), { signal });
    document.addEventListener("visibilitychange", () => this.input.clear(), {
      signal,
    });
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture(e.pointerId);
        this.drag = {
          x: e.clientX,
          y: e.clientY,
          id: e.pointerId,
          pan: e.button === 2 || e.shiftKey,
        };
      },
      { signal },
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        if (this.drag?.id !== e.pointerId) return;
        const dx = e.clientX - this.drag.x,
          dy = e.clientY - this.drag.y;
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
        if (this.mode === "Overview") {
          if (this.drag.pan) {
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
        } else if (this.mode === "Walk" || this.mode === "Drone") {
          this.pose.yaw += dx * 0.004;
          this.previous.yaw = this.pose.yaw;
          this.pitch = clamp(this.pitch - dy * 0.0038, -1.4, 1.4);
        }
      },
      { signal },
    );
    const release = () => {
      this.drag = undefined;
    };
    canvas.addEventListener("pointerup", release, { signal });
    canvas.addEventListener("pointercancel", release, { signal });
    canvas.addEventListener("lostpointercapture", release, { signal });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), {
      signal,
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (this.mode !== "Overview") return;
        e.preventDefault();
        this.distance = clamp(
          this.distance * Math.exp(e.deltaY * 0.0014),
          16,
          (this.world?.radius ?? 500) * 2.8,
        );
      },
      { passive: false, signal },
    );
    this.loop = requestAnimationFrame(this.animate);
  }

  setActive(active: boolean) {
    if (this.active === active || this.hooks.signal.aborted) return;
    this.active = active;
    this.input.clear();
    this.drag = undefined;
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
      this.view.setWorld(world, shift);
    }
    this.walkFrame = undefined;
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
      const dx = x - this.previous.x,
        dz = z - this.previous.z;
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
        radius * 0.45,
        Math.max(radius * 0.24, Math.abs(this.speed) * 5),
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

  setLayers(layers: Layers) {
    this.view.setLayers(layers);
  }

  setMode(mode: Mode) {
    if (this.mode === mode) return;
    const at: XY = [this.pose.x, this.pose.z];
    this.mode = mode;
    this.waitingStart = undefined;
    this.perspective = "Chase";
    this.input.clear();
    this.pitch = mode === "Drone" ? -0.24 : 0;
    this.playing = false;
    this.onCamera(defaultCamera[mode]);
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
    this.routeClock = 0;
    this.playing = false;
    this.waitingStart = undefined;
    this.drawJourney();
    if (this.mode === "Navigate") this.reset();
  }

  private drawJourney() {
    if (!this.world) return;
    const points = this.journey?.points ?? [];
    this.view.setRoute(this.world, points);
    this.routeLabels = clipRoute(
      points.map(this.local.toLocal),
      this.world.radius,
    ).flatMap((chunk, index) => [
      ...(index ? [null] : []),
      ...chunk.map(([x, z]): [number, number, number] => [
        x,
        this.floor(x, z) + 0.5,
        z,
      ]),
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
    this.pose = { x, z, y: this.floor(x, z), yaw: point.bearing * rad };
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
    if (enabled) this.input.add(code);
    else this.input.delete(code);
  }

  cycleCamera() {
    if (this.mode !== "Drive" && this.mode !== "Navigate") return;
    this.perspective =
      this.perspective === "Chase"
        ? "Overhead"
        : this.perspective === "Overhead"
          ? "Driver view"
          : "Chase";
    this.tracking = false;
    this.onCamera(this.perspective);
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
    this.walkFrame = undefined;
    if (this.mode === "Overview") this.recenter();
    this.clock.reset();
    this.speed = 0;
    this.jump = 0;
    this.drivetrain = { ...parkedMotion };
    this.routeClock = 0;
    this.tracking = false;
    if (this.mode === "Navigate" && this.journey) {
      this.seekRoute(0);
      return;
    }
    const spawn =
      this.mode === "Drive" || this.mode === "Walk"
        ? this.safeSpawn(start, this.mode === "Drive")
        : { at: start, yaw: 0.45 };
    const [x, z] = spawn.at;
    this.waitingStart = undefined;
    const y = this.floor(x, z) + (this.mode === "Drone" ? 26 : 0);
    this.pose = { x, y, z, yaw: spawn.yaw };
    this.previous = { ...this.pose };
  }

  private safeSpawn(at: XY, drive: boolean) {
    if (!this.world) return { at, yaw: 0 };
    const road = roadSpawn(this.world.roads, at, drive);
    const open = ([x, z]: XY) => {
      const floor = this.floor(x, z);
      return (
        !this.physics.blocked(x, z, floor, floor + 1.8, drive ? 1.45 : 0.42) &&
        this.inWorld(x, z)
      );
    };
    if (!drive && open(at)) return { at, yaw: road.yaw };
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
    if (!this.world || this.mode === "Overview") return;
    this.previous = { ...this.pose };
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
      const step = this.traffic?.at(nextClock);
      const r = sample(route, step?.progress ?? nextClock / route.seconds);
      const [x, z] = this.local.toLocal(r.at);
      if (!this.inWorld(x, z)) {
        this.speed = 0;
        return;
      }
      this.routeClock = nextClock;
      this.speed = step?.speed ?? route.offsets.at(-1)! / route.seconds;
      this.pose = { x, y: this.floor(x, z), z, yaw: r.bearing * rad };
      return;
    }
    const { x, y, z, yaw } = this.pose;
    const forward =
      +this.pressed("KeyW", "ArrowUp") - +this.pressed("KeyS", "ArrowDown");
    const turn =
      +this.pressed("KeyD", "ArrowRight") - +this.pressed("KeyA", "ArrowLeft");
    let dx = 0,
      dz = 0,
      nextY = y,
      facing = yaw;
    if (this.mode === "Drive") {
      this.drivetrain = updateVehicle(
        this.drivetrain,
        dt,
        {
          throttle: forward,
          steering: turn,
          brake: this.pressed("Space"),
          limit: 15.65 * this.movementRate,
          signal: 0,
        },
        this.movementTuning,
      );
      this.speed = this.drivetrain.speed;
      const delta =
        (this.speed / wheelbase) * Math.tan(this.drivetrain.steering) * dt;
      dx = Math.sin(yaw + delta * 0.5) * this.speed * dt;
      dz = -Math.cos(yaw + delta * 0.5) * this.speed * dt;
      facing += delta;
    } else {
      const flying = this.mode === "Drone";
      const boost = this.pressed("ShiftLeft", "ShiftRight");
      const rate = flying ? (boost ? 28 : 13) : boost ? 5.2 : 2.15;
      const target =
        Math.min(1, Math.hypot(forward, turn)) * rate * this.movementRate;
      this.speed = blend(
        this.speed,
        target,
        1 - Math.exp(-dt * (flying ? 4 : 9)),
      );
      const norm = Math.hypot(forward, turn) || 1;
      dx =
        ((Math.sin(yaw) * forward + Math.cos(yaw) * turn) / norm) *
        this.speed *
        dt;
      dz =
        ((-Math.cos(yaw) * forward + Math.sin(yaw) * turn) / norm) *
        this.speed *
        dt;
      if (flying) {
        nextY = clamp(
          y +
            (+this.pressed("Space", "KeyE") - +this.pressed("KeyQ")) *
              dt *
              11 *
              this.movementRate,
          this.floor(x, z) + 0.8,
          420,
        );
      } else {
        if (
          this.pressed("Space") &&
          y <= this.floor(x, z) + 0.06 &&
          this.jump <= 0
        )
          this.jump = 4.5;
        this.jump -= dt * 9.81;
        nextY = Math.max(this.floor(x, z), y + this.jump * dt);
        if (nextY === this.floor(x, z)) this.jump = 0;
      }
    }
    const drive = this.mode === "Drive";
    const flying = this.mode === "Drone";
    const radius = drive ? 1.22 : flying ? 0.58 : 0.33;
    const test = (nx: number, nz: number, ny: number) => {
      const bottom = drive ? this.floor(nx, nz) : ny;
      return (
        this.inWorld(nx, nz) &&
        !this.physics.blocked(
          nx,
          nz,
          bottom,
          bottom + (flying ? 0.6 : 1.8),
          radius,
        ) &&
        (!drive ||
          (!this.physics.blocked(
            nx + Math.sin(facing) * 1.1,
            nz - Math.cos(facing) * 1.1,
            bottom,
            bottom + 1.6,
            0.85,
          ) &&
            !this.physics.blocked(
              nx - Math.sin(facing) * 1.1,
              nz + Math.cos(facing) * 1.1,
              bottom,
              bottom + 1.6,
              0.85,
            )))
      );
    };
    const clearPath = (nx: number, nz: number, ny: number) => {
      const steps = Math.max(
        1,
        Math.ceil(Math.hypot(nx - x, nz - z, ny - y) / 0.75),
      );
      for (let i = 1; i <= steps; i++) {
        const fraction = i / steps;
        if (
          !test(
            blend(x, nx, fraction),
            blend(z, nz, fraction),
            blend(y, ny, fraction),
          )
        )
          return false;
      }
      return true;
    };
    let nx = x + dx,
      nz = z + dz;
    if (!clearPath(nx, nz, nextY)) {
      if (drive) {
        this.drivetrain = { ...this.drivetrain, speed: 0, braking: true };
        this.speed = 0;
        facing = yaw;
        nx = x;
        nz = z;
      } else {
        nx = clearPath(nx, z, nextY) ? nx : x;
        nz = clearPath(nx, nz, nextY) ? nz : z;
        if (!clearPath(nx, nz, nextY)) nextY = y;
      }
    }
    const ground = this.floor(nx, nz);
    this.pose = {
      x: nx,
      z: nz,
      y: drive ? ground : Math.max(ground + (flying ? 0.8 : 0), nextY),
      yaw: facing,
    };
  };

  private animate = (now: number) => {
    this.loop = requestAnimationFrame(this.animate);
    const dt = this.last ? (now - this.last) / 1000 : 1 / 60;
    this.last = now;
    if (!this.world || document.hidden) return;
    const t = this.clock.advance(dt, 1, this.tick);
    this.prefetch(now);
    const x = blend(this.previous.x, this.pose.x, t),
      y = blend(this.previous.y, this.pose.y, t),
      z = blend(this.previous.z, this.pose.z, t);
    const yaw = this.previous.yaw + angle(this.previous.yaw, this.pose.yaw) * t;
    const { camera, vehicle, person, drone } = this.view;
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    const driving =
      this.mode === "Drive" ||
      (this.mode === "Navigate" && Boolean(this.journey));
    person.visible = this.mode === "Walk";
    person.position.set(x, y + 0.055, z);
    person.rotation.y = -yaw;
    vehicle.visible = driving && this.perspective !== "Driver view";
    vehicle.position.set(x, y + 0.075, z);
    vehicle.rotation.y = -yaw;
    drone.visible = this.mode === "Drone";
    if (drone.visible) {
      drone.position.set(x, y, z);
      drone.rotation.y = -yaw;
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
        leadPosition = [lx, this.floor(lx, lz), lz, -lead.bearing * rad];
    }
    this.view.setLeadVehicle(leadPosition);
    const travel =
      this.mode === "Navigate" && this.journey
        ? this.progressAt(this.routeClock) * this.journey.offsets.at(-1)!
        : this.drivetrain.travel;
    this.view.animateActors(this.drivetrain.steering, travel, now);
    const step =
      person.visible && this.walkFrame
        ? Math.hypot(x - this.walkFrame[0], z - this.walkFrame[1])
        : 0;
    this.walkFrame = person.visible ? [x, z] : undefined;
    this.view.animatePedestrian(
      step,
      dt > 0 ? step / dt : 0,
      dt,
      this.floor(x, z),
    );
    if (this.mode === "Overview") {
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
      this.eye.set(x + sin * 0.55, y + 1.45, z - cos * 0.55);
      this.look.set(x + sin * 15, y + 1.35, z - cos * 15);
    } else if (driving && this.perspective === "Overhead") {
      this.eye.set(x, y + 33, z + 2);
      this.look.set(x, y, z - 0.8);
    } else if (driving) {
      const length = 8.8 + Math.abs(this.speed) * 0.23;
      this.eye.set(
        x - sin * length,
        y + 4.3 + Math.abs(this.speed) * 0.07,
        z + cos * length,
      );
      this.look.set(x + sin * 5, y + 1.3, z - cos * 5);
    } else if (this.mode === "Walk") {
      const followLength = 4.1,
        shoulder = 0.48;
      this.eye.set(
        x - sin * followLength + cos * shoulder,
        y + 2.3 + Math.sin(this.pitch) * -1.2,
        z + cos * followLength + sin * shoulder,
      );
      this.look.set(
        x + sin * 6 + cos * shoulder,
        y + 0.65 + Math.sin(this.pitch) * 4,
        z - cos * 6 + sin * shoulder,
      );
      // Pull inward along the camera boom when a building is behind the player.
      const anchorY = y + 1.55;
      for (let n = 1; n <= 8; n++) {
        const t = n / 8;
        const lx = blend(x, this.eye.x, t),
          ly = blend(anchorY, this.eye.y, t),
          lz = blend(z, this.eye.z, t);
        if (!this.physics.blocked(lx, lz, ly - 0.12, ly + 0.12, 0.19)) continue;
        const safe = Math.max(0.14, (n - 1) / 8);
        this.eye.set(
          blend(x, this.eye.x, safe),
          blend(anchorY, this.eye.y, safe),
          blend(z, this.eye.z, safe),
        );
        break;
      }
    } else if (this.mode === "Drone") {
      this.eye.set(x - sin * 4, y + 2.2, z + cos * 4);
      this.look.set(x + sin * 7, y + 1.6 + this.pitch * 5, z - cos * 7);
    } else {
      this.eye.set(x + 90, y + 105, z + 115);
      this.look.set(x, y, z);
    }
    this.eye.y = Math.max(
      this.eye.y,
      this.floor(this.eye.x, this.eye.z) + 0.35,
    );
    const dtSmooth =
      this.tracking && !(driving && this.perspective === "Driver view")
        ? 1 - Math.exp(-dt * (this.mode === "Overview" ? 12 : driving ? 7 : 19))
        : 1;
    camera.position.lerp(this.eye, dtSmooth);
    this.goal.lerp(this.look, dtSmooth);
    camera.up.copy(up);
    camera.lookAt(this.goal);
    this.tracking = true;
    this.view.draw();
    this.updateLabels(now, x, z);
    this.positionLabels();
    if (dt > 0 && dt < 0.5) {
      this.timing.push(dt * 1000);
      if (this.timing.length > 120) this.timing.shift();
    }
    if (now - this.lastSnapshot < 180) return;
    this.lastSnapshot = now;
    const frames = [...this.timing].sort((a, b) => a - b);
    const [mx, mz] = this.mode === "Overview" ? this.target : [x, z];
    const meter = this.view.renderer.info.render;
    const progress = this.progressAt(this.routeClock);
    const upcoming = this.journey?.turns[sample(this.journey, progress).next];
    this.onFrame({
      trajectory:
        this.mode === "Drive"
          ? projectedPath(
              [mx, mz],
              yaw,
              this.speed,
              this.drivetrain.steering,
              wheelbase,
            )
          : [],
      at: this.local.toGeo(mx, mz),
      x: mx,
      z: mz,
      heading:
        ((((this.mode === "Overview" ? -this.orbit : yaw) / rad) % 360) + 360) %
        360,
      kmh: this.mode === "Overview" ? 0 : Math.abs(this.speed) * 3.6,
      agl: Math.max(0, y - this.floor(x, z)),
      fps:
        1000 /
        (frames.reduce((a, b) => a + b, 0) / (frames.length || 1) || 16.7),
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
    this.hooks.abort();
    this.view.close();
  }
}
