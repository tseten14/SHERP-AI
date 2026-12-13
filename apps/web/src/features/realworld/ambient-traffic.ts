import { contactShadows } from "./contact-shadows";
import { DrivingSurface, drivingSurfaces, edgeDeck } from "./driving-surface";
import { playerProfile, type PlayerProfile } from "./player-vehicle";
import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  MeshStandardMaterial,
  MeshBasicMaterial,
  type Frustum,
  type Raycaster,
  Object3D,
  Sphere,
  SphereGeometry,
} from "three";
import { coachwork, roadWheel } from "./actor-meshes";
import { uploadInstances } from "./instance-upload";
import { frame, type XY } from "./geo";
import { rideSurface } from "./ground-vehicle";
import { playbackCorridor, type MobileObstacle } from "./mobility-contact";
import { surfaceAt } from "./terrain";
import {
  TrafficNetwork,
  signalAspect,
  type TrafficDensity,
} from "./traffic-network";
import type { World } from "./world.worker";

import { DetailedMobility, signalling } from "./detailed-mobility";
import {
  defaultPopulation,
  fleet,
  parkingLimit,
  peopleLimit,
  vehicleLimit,
  type Population,
} from "./population";
import type { ObservedActor } from "./observed-traffic";

const vehicleCapacity = 2 * vehicleLimit + parkingLimit;
const paint = ["#b4c1be", "#576c7c", "#ba6149", "#dedcd3", "#495954"];
const unit = new Color();

// Procedural scenario actors. Shared materials and geometry keep the draw count bounded.
export class AmbientTraffic {
  readonly group = new Group();
  private readonly contacts = contactShadows(vehicleCapacity + peopleLimit);
  private readonly transform = new Object3D();
  private readonly actorBounds = new Sphere();
  private readonly visibleActors: AmbientTraffic["actors"] = [];
  private readonly actorHeights: number[] = [];
  private network?: TrafficNetwork;
  private playbackSpace?: ReturnType<typeof playbackCorridor>;
  private readonly box = new BoxGeometry(1, 1, 1);
  private readonly sphere = new SphereGeometry(0.5, 8, 6);
  private readonly material = new MeshStandardMaterial({ roughness: 0.74 });
  private readonly bodyShape = coachwork(false);
  private readonly cabinShape = coachwork(true);
  private readonly wheelShape = roadWheel();
  private readonly enamel = new MeshStandardMaterial({
    roughness: 0.32,
    metalness: 0.35,
  });
  private readonly glass = new MeshStandardMaterial({
    roughness: 0.16,
    metalness: 0.5,
  });
  private readonly rims = new MeshStandardMaterial({
    roughness: 0.63,
    vertexColors: true,
  });
  private readonly bodies = new InstancedMesh(
    this.bodyShape,
    this.enamel,
    vehicleCapacity,
  );
  private readonly cabins = new InstancedMesh(
    this.cabinShape,
    this.glass,
    vehicleCapacity,
  );
  private readonly roofs = new InstancedMesh(
    this.bodyShape,
    this.enamel,
    vehicleCapacity,
  );
  private readonly wheels = new InstancedMesh(
    this.wheelShape,
    this.rims,
    vehicleCapacity * 4,
  );
  private readonly walkers = new InstancedMesh(
    this.sphere,
    this.material,
    peopleLimit,
  );
  private readonly heads = new InstancedMesh(
    this.sphere,
    this.material,
    peopleLimit,
  );
  private readonly legs = new InstancedMesh(
    this.sphere,
    this.material,
    peopleLimit * 2,
  );
  private readonly arms = new InstancedMesh(
    this.sphere,
    this.material,
    peopleLimit * 4,
  );
  private readonly shoes = new InstancedMesh(
    this.box,
    this.material,
    peopleLimit * 2,
  );
  private readonly calves = new InstancedMesh(
    this.sphere,
    this.material,
    peopleLimit * 2,
  );
  private readonly sampleGround = (x: number, z: number) =>
    surfaceAt(this.world.grid, x, z);

  private readonly lensMaterial = new MeshBasicMaterial();
  private readonly lamps = new InstancedMesh(
    this.box,
    this.lensMaterial,
    vehicleCapacity * 6,
  );
  private readonly batches = [
    [this.bodies, 1, false],
    [this.cabins, 1, false],
    [this.roofs, 1, false],
    [this.wheels, 4, false],
    [this.lamps, 6, false],
    [this.walkers, 1, true],
    [this.heads, 1, true],
    [this.legs, 2, true],
    [this.calves, 2, true],
    [this.arms, 4, true],
    [this.shoes, 2, true],
  ] as const;
  private signals: InstancedMesh;
  private readonly visibleSignals: World["objects"] = [];
  private signalPositions: World["objects"];
  private priorAspect = "";
  private dirty = true;
  private economy = false;
  private readonly detailed = new DetailedMobility(() => {
    this.dirty = true;
  });
  private readonly carIds: number[] = [];
  private readonly walkerIds: number[] = [];
  private observed: ObservedActor[] = [];
  private config: Population = defaultPopulation;
  private hour = 14;
  private seconds = 0;
  private alpha = 1;
  private cameraX = 0;
  private cameraZ = 0;
  private cameraY: number | undefined;
  private roads: DrivingSurface;
  constructor(private world: World) {
    this.roads = drivingSurfaces(world.roads, this.sampleGround);
    this.group.add(this.detailed.group, this.contacts);
    this.signalPositions = this.findSignals(world);
    this.signals = this.makeSignals();
    this.group.name = "Simulated street traffic";
    for (const [mesh, , person] of this.batches) {
      mesh.castShadow = !person && mesh !== this.lamps;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }
  private findSignals(world: World) {
    return world.objects.filter(
      (item) =>
        item.category === "traffic signals" && item.geometryType === "Point",
    );
  }
  private makeSignals() {
    const mesh = new InstancedMesh(
      this.sphere,
      this.lensMaterial,
      Math.max(1, this.signalPositions.length * 4),
    );
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.name = "Scenario signal aspects";
    this.group.add(mesh);
    return mesh;
  }
  get signalSeconds() { return this.seconds; }
  get actors() {
    if (!this.config.enabled) return [];
    const synthetic = this.network?.actors ?? [];
    return this.observed.length ? [...synthetic, ...this.observed] : synthetic;
  }
  preloadAssets() {
    return this.detailed.preload();
  }
  get counts() {
    let vehicles = 0,
      pedestrians = 0,
      parked = 0,
      historical = 0;
    if (this.config.enabled)
      for (const a of this.network?.actors ?? []) {
        if (a.kind === "pedestrian") pedestrians++;
        else {
          vehicles++;
          if (a.stall) parked++;
          else if (a.edge.aadt) historical++;
        }
      }
    return { vehicles, pedestrians, parked, historical };
  }
  get detailCounts() {
    return this.detailed.diagnostics;
  }
  setObserved(actors: ObservedActor[]) {
    this.observed = actors;
    this.dirty = true;
  }
  forEachActor(
    visit: (
      kind: "vehicle" | "pedestrian",
      x: number,
      y: number,
      z: number,
      yaw: number,
      speed: number,
      shape?: readonly number[],
    ) => void,
  ) {
    for (const a of this.actors)
      visit(
        a.kind === "pedestrian" ? "pedestrian" : "vehicle",
        a.x,
        surfaceAt(this.world.grid, a.x, a.z) +
          edgeDeck(a.edge, a.x, a.z, this.sampleGround) +
          0.12,
        a.z,
        -a.yaw,
        a.speed,
        a.model ? fleet[a.model] : undefined,
      );
  }
  pickActor(ray: Raycaster) {
    if (!this.group.visible || !this.actors.length) return null;
    // Bound each instanced batch after motion before testing it on a click.
    // The draw path keeps frustum culling disabled for these small moving pools.
    const meshes = this.batches.map(([mesh]) => mesh);
    for (const mesh of meshes) {
      if (
        "computeBoundingSphere" in mesh &&
        typeof mesh.computeBoundingSphere === "function"
      )
        mesh.computeBoundingSphere();
    }
    const hit = ray.intersectObjects(meshes, false)[0];
    const detail = this.detailed.pick(ray);
    let id: number | undefined,
      distance = Infinity;
    if (hit?.instanceId !== undefined) {
      const batch = this.batches.find(([m]) => hit.object === m);
      if (batch) {
        const [, parts, person] = batch;
        id = (person ? this.walkerIds : this.carIds)[
          Math.floor(hit.instanceId / parts)
        ];
        distance = hit.distance;
      }
    }
    if (detail && detail.distance < distance) {
      id = detail.id;
      distance = detail.distance;
    }
    const actor = this.actors.find((a) => a.id === id);
    if (!actor) return null;
    return {
      kind: "scenario-actor",
      distance,
      point: [
        actor.x,
        surfaceAt(this.world.grid, actor.x, actor.z) +
          edgeDeck(actor.edge, actor.x, actor.z, this.sampleGround),
        actor.z,
      ] as [number, number, number],
      actor: {
        id: actor.id,
        model: actor.model,
        observed: "observed" in actor ? actor.observed : undefined,
        parked: !!actor.stall,
        counted: "aadt" in actor.edge && !!actor.edge.aadt,
        kind: actor.shuttle ? "shuttle" : actor.kind,
        speed: actor.speed,
        heading: ((actor.yaw * 180) / Math.PI + 360) % 360,
      },
    };
  }
  setDensity(density: TrafficDensity) {
    this.setPopulation(
      {
        ...this.config,
        enabled: density > 0,
        vehicles: density === 2 ? 1.5 : 1,
      },
      this.hour,
      this.cameraX,
      this.cameraZ,
    );
  }
  reservePlayback(paths: XY[][], vehicle: PlayerProfile) {
    if (!this.playbackSpace && !paths.length) return false;
    this.playbackSpace = playbackCorridor(paths, vehicle);
    this.network?.reservePlayback(this.playbackSpace);
    this.dirty = true;
    return true;
  }
  setPopulation(
    config: Population,
    hour: number,
    focusX = 0,
    focusZ = 0,
    ego?: MobileObstacle,
  ) {
    this.config = config;
    this.hour = hour;
    if (config.enabled && !this.network) {
      this.network = new TrafficNetwork(
        this.world.roads,
        this.world.objects,
        this.world.parkingAreas,
        this.world.colliders.concat(this.world.barriers),
        this.sampleGround,
        this.world.trafficLayout,
      );
      this.network.setSeconds(this.seconds);
      this.network.reservePlayback(this.playbackSpace);
    }
    this.network?.setPopulation(config, hour, focusX, focusZ, ego);
    this.dirty = true;
    return this.network;
  }
  streamWorld(
    world: World,
    config: Population,
    hour: number,
    ego?: MobileObstacle,
  ) {
    const from = frame(this.world.center);
    const previous = this.network;
    this.world = world;
    this.network = undefined;
    this.playbackSpace = undefined;
    this.observed = [];
    this.roads = drivingSurfaces(world.roads, this.sampleGround);
    this.signalPositions = this.findSignals(world);
    this.signals.removeFromParent();
    this.signals.dispose();
    this.signals = this.makeSignals();
    this.priorAspect = "";
    const network = this.setPopulation(config, hour, ego?.x, ego?.z, ego);
    if (previous) {
      const to = frame(world.center);
      network?.continueFrom(
        previous,
        (x, z) => to.toLocal(from.toGeo(x, z)),
        ego,
      );
    }
  }
  clearPlacement(ego: MobileObstacle) {
    this.network?.clearPlacement(ego);
    this.dirty = true;
  }
  step(dt: number, ego?: MobileObstacle, traction = 1, hazards: readonly MobileObstacle[] = []) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.network) {
      this.network.traction = traction;
      this.network.hazards = hazards;
    }
    this.network?.step(dt, ego, this.observed);
    this.seconds = this.network?.seconds ?? this.seconds + dt;
    if (
      this.config.enabled ||
      signalAspect(this.seconds, 0, 1) + signalAspect(this.seconds, 1, 0) !==
        this.priorAspect
    )
      this.dirty = true;
  }
  refresh(
    alpha = 1,
    cameraX = this.cameraX,
    cameraZ = this.cameraZ,
    cameraY = this.cameraY,
    economy = this.economy,
    frustum?: Frustum,
  ) {
    if (economy !== this.economy) {
      this.economy = economy;
      this.dirty = true;
    }
    this.updateSignals(frustum);
    if (!this.config.enabled && !this.dirty) return;
    const interpolation = Math.max(0, Math.min(1, alpha));
    if (
      !this.dirty &&
      this.alpha === interpolation &&
      this.cameraX === cameraX &&
      this.cameraZ === cameraZ &&
      this.cameraY === cameraY &&
      !frustum
    )
      return;
    this.alpha = interpolation;
    this.cameraX = cameraX;
    this.cameraZ = cameraZ;
    this.cameraY = cameraY;
    this.update(frustum);
  }
  private updateSignals(frustum?: Frustum) {
    const seconds = this.seconds;
    const ns = signalAspect(seconds, 0, 1),
      ew = signalAspect(seconds, 1, 0);
    // Only repack when a lens enters or leaves the frustum, or its phase
    // changes. Use the full signal cycle's extent so a new colour never pops in.
    const visible = this.visibleSignals;
    let count = 0;
    let changed = ns + ew !== this.priorAspect;
    for (const signal of this.signalPositions) {
      if (frustum) {
        this.actorBounds.center.set(signal.x, signal.height + 3.32, signal.z);
        this.actorBounds.radius = 0.5;
        if (!frustum.intersectsSphere(this.actorBounds)) continue;
      }
      if (visible[count] !== signal) changed = true;
      visible[count++] = signal;
    }
    if (changed || count !== visible.length) {
      visible.length = count;
      this.priorAspect = ns + ew;
      const colors = { red: "#ff553b", amber: "#ffce55", green: "#85e59e" };
      visible.forEach((item, i) => {
        for (let side = 0; side < 4; side++) {
          const angle = (side * Math.PI) / 2,
            aspect = side % 2 ? ew : ns;
          const t = this.transform;
          t.position.set(
            item.x + Math.sin(angle) * 0.15,
            item.height + 3.55 - { red: 0, amber: 1, green: 2 }[aspect] * 0.23,
            item.z + Math.cos(angle) * 0.15,
          );
          t.rotation.set(0, angle, 0);
          t.scale.set(0.14, 0.14, 0.055);
          t.updateMatrix();
          this.signals.setMatrixAt(i * 4 + side, t.matrix);
          this.signals.setColorAt(i * 4 + side, unit.set(colors[aspect]));
        }
      });
      this.signals.count = count * 4;
      uploadInstances(this.signals);
    }
  }
  private update(frustum?: Frustum) {
    this.dirty = false;
    const seconds = this.seconds;
    let cars = 0,
      people = 0;
    const actors = this.visibleActors;
    const heights = this.actorHeights;
    actors.length = 0;
    heights.length = 0;
    const pedestrianRangeSq = (this.economy ? 145 : 280) ** 2;
    const vehicleRangeSq = (this.economy ? 260 : 540) ** 2;
    for (const actor of this.actors) {
      const x = actor.priorX + (actor.x - actor.priorX) * this.alpha;
      const z = actor.priorZ + (actor.z - actor.priorZ) * this.alpha;
      const pedestrian = actor.kind === "pedestrian";
      const rangeSq = pedestrian ? pedestrianRangeSq : vehicleRangeSq;
      if ((x - this.cameraX) ** 2 + (z - this.cameraZ) ** 2 > rangeSq)
        continue;
      const height =
        this.sampleGround(x, z) + edgeDeck(actor.edge, x, z, this.sampleGround);
      if (frustum) {
        this.actorBounds.center.set(x, height + (pedestrian ? 0.9 : 1.5), z);
        // Include nearby off-screen casters and the whole vehicle through turns.
        this.actorBounds.radius = pedestrian ? 4 : 7;
        if (!frustum.intersectsSphere(this.actorBounds)) continue;
      }
      actors.push(actor);
      heights.push(height);
    }
    this.carIds.length = 0;
    this.walkerIds.length = 0;
    this.detailed.begin(
      actors,
      this.cameraX,
      this.cameraZ,
      this.economy && this.config.animation === "adaptive"
        ? "economy"
        : this.config.animation,
      this.cameraY === undefined || !actors.length
        ? Infinity
        : Math.max(
            0,
            this.cameraY - this.sampleGround(this.cameraX, this.cameraZ),
          ),
    );
    this.contacts.count = 0;
    const slopeRangeSq = (this.economy ? 65 : 110) ** 2;
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      const x = a.priorX + (a.x - a.priorX) * this.alpha,
        z = a.priorZ + (a.z - a.priorZ) * this.alpha;
      const dyaw = Math.atan2(
        Math.sin(a.yaw - a.priorYaw),
        Math.cos(a.yaw - a.priorYaw),
      );
      const yaw = a.priorYaw + dyaw * this.alpha;
      const pedestrian = a.kind === "pedestrian";
      const near =
        (x - this.cameraX) ** 2 + (z - this.cameraZ) ** 2 < slopeRangeSq;
      let surface: ReturnType<typeof rideSurface> | undefined;
      if (!pedestrian && near) {
        const hasProfile =
          "surfaceA" in a.edge || "deckEnd" in a.edge || a.edge.deck !== 0;
        const ground = hasProfile
          ? (wx: number, wz: number) => {
              const base = this.sampleGround(wx, wz);
              const hint = base + edgeDeck(a.edge, wx, wz, this.sampleGround),
                candidate = this.roads.sample(wx, wz, base, hint);
              return Math.abs(candidate.height - hint) < 1.65
                ? candidate.height
                : hint;
            }
          : this.sampleGround;
        surface = rideSurface(
          x, z, yaw, ground, a.model ? playerProfile(a.model) : undefined,
        );
      }
      const y = (surface?.height ?? heights[i]) + (pedestrian ? 0.044 : 0.075);
      const sin = Math.sin(yaw),
        cos = Math.cos(yaw);
      const pitch = surface?.pitch ?? 0,
        roll = surface?.roll ?? 0;
      if (near && this.contacts.count < this.contacts.instanceMatrix.count) {
        const [length, width] = fleet[a.model ?? "sedan"];
        const t = this.transform;
        t.position.set(x, y + (pedestrian ? .036 : .065), z);
        t.rotation.set(pitch, -yaw, roll, "YXZ");
        t.scale.set(pedestrian ? .62 : width * 1.35, 1, pedestrian ? .84 : length * 1.23);
        t.updateMatrix();
        this.contacts.setMatrixAt(this.contacts.count++, t.matrix);
      }
      if (
        this.detailed.write(
          a,
          x,
          y,
          z,
          yaw,
          pitch,
          roll,
          seconds,
          this.hour < 7 || this.hour >= 19,
        )
      )
        continue;
      if (pedestrian) this.walkerIds.push(a.id);
      else this.carIds.push(a.id);
      const worldX = x,
        worldZ = z;
      const [modelLength, modelWidth, modelHeight] = fleet[a.model ?? "sedan"];
      const part = (
        mesh: InstancedMesh,
        i: number,
        x: number,
        h: number,
        z: number,
        w: number,
        dy: number,
        l: number,
        color: string | null,
        rx = 0,
        rz = 0,
        steer = 0,
      ) => {
        const t = this.transform;
        // Small ground-slope angles in actor coordinates keep all four tyres on the pavement.
        if (!pedestrian) {
          const sx = modelWidth / 1.84,
            sy = modelHeight / (a.kind === "van" ? 1.93 : 1.51);
          x *= sx;
          h *= sy;
          w *= sx;
          dy *= sy;
        }
        const height = h - z * Math.sin(pitch) + x * Math.sin(roll);
        t.position.set(
          worldX + x * cos - z * sin,
          y + height,
          worldZ + x * sin + z * cos,
        );
        t.rotation.set(pitch + rx, -yaw - steer, roll + rz, "YXZ");
        t.scale.set(w, dy, l);
        t.updateMatrix();
        mesh.setMatrixAt(i, t.matrix);
        if (color) mesh.setColorAt(i, unit.set(color));
      };
      if (pedestrian) {
        // Distance phase locks footfalls to the walked path as pedestrians slow and stop.
        const pace = Math.min(1, a.speed / 1.1),
          phase = (a.distance * 2 * Math.PI) / 1.42 + a.id * 1.7;
        const bob = (1 - Math.cos(phase * 2)) * 0.014 * pace;
        const skin = ["#976e54", "#c69976", "#8a604a", "#d8b090"][a.id % 4];
        const jacket = paint[Math.abs(a.id) % paint.length];
        part(
          this.walkers,
          people,
          0,
          1.14 + bob,
          0,
          0.49,
          0.66,
          0.3,
          jacket,
          -0.05 * pace,
        );
        part(
          this.heads,
          people,
          0,
          1.61 + bob,
          -0.025,
          0.225,
          0.29,
          0.235,
          skin,
        );
        for (let i = 0; i < 2; i++) {
          const side = i === 0 ? -1 : 1,
            cycle = phase + i * Math.PI;
          const thigh = Math.sin(cycle) * 0.51 * pace;
          const shin = thigh - Math.max(0, Math.cos(cycle)) * 0.81 * pace;
          const kneeY = 0.84 + bob - 0.398 * Math.cos(thigh),
            kneeZ = -0.398 * Math.sin(thigh);
          const ankleY = kneeY - 0.386 * Math.cos(shin),
            ankleZ = kneeZ - 0.386 * Math.sin(shin);
          const strap = people * 2 + i,
            x = 0.108 * side;
          part(
            this.legs,
            strap,
            x,
            0.84 + bob - 0.199 * Math.cos(thigh),
            -0.199 * Math.sin(thigh),
            0.172,
            0.43,
            0.18,
            "#35414a",
            thigh,
          );
          part(
            this.calves,
            strap,
            x,
            kneeY - 0.193 * Math.cos(shin),
            kneeZ - 0.193 * Math.sin(shin),
            0.13,
            0.41,
            0.14,
            "#35414a",
            shin,
          );
          part(
            this.shoes,
            strap,
            x,
            Math.max(0.045, ankleY),
            ankleZ - 0.044,
            0.143,
            0.086,
            0.23,
            "#343636",
            shin * 0.3,
          );
          const arm = -thigh * 0.8,
            forearm = arm + 0.34 + Math.max(0, -Math.cos(cycle)) * 0.13 * pace;
          const elbowY = 1.36 + bob - 0.262 * Math.cos(arm),
            elbowZ = -0.262 * Math.sin(arm);
          part(
            this.arms,
            people * 4 + i * 2,
            0.223 * side,
            1.36 + bob - 0.131 * Math.cos(arm),
            -0.131 * Math.sin(arm),
            0.119,
            0.295,
            0.123,
            jacket,
            arm,
          );
          part(
            this.arms,
            people * 4 + i * 2 + 1,
            0.228 * side,
            elbowY - 0.119 * Math.cos(forearm),
            elbowZ - 0.119 * Math.sin(forearm),
            0.095,
            0.262,
            0.105,
            skin,
            forearm,
          );
        }
        people++;
      } else {
        const van = a.kind === "van",
          length = modelLength;
        const color = a.shuttle
          ? "#d1af73"
          : paint[Math.abs(a.id) % paint.length];
        const dive = Math.max(-0.045, Math.min(0.045, a.acceleration * 0.007));
        const lean = Math.max(
          -0.055,
          Math.min(0.055, a.turnRate * a.speed * 0.013),
        );
        part(
          this.bodies,
          cars,
          0,
          0.625,
          0,
          1.84,
          0.62,
          length,
          color,
          dive,
          lean,
        );
        const cabY = van ? 1.41 : 1.18,
          cabLength = length * (van ? 0.78 : 0.64),
          cabHeight = van ? 0.98 : 0.6;
        part(
          this.cabins,
          cars,
          0,
          cabY,
          0.12,
          1.7,
          cabHeight,
          cabLength,
          "#5d7982",
          dive,
          lean,
        );
        part(
          this.roofs,
          cars,
          0,
          cabY + cabHeight * 0.48,
          0.17,
          1.28,
          0.065,
          cabLength * 0.47,
          color,
          dive,
          lean,
        );
        const steer = Math.atan2(a.turnRate * 2.65, Math.max(1.1, a.speed));
        const indicator = signalling(a, seconds);
        for (let i = 0; i < 2; i++) {
          const side = i === 0 ? -1 : 1;
          part(
            this.lamps,
            cars * 6 + i,
            side * 0.61,
            0.73,
            -length * 0.495,
            0.41,
            0.08,
            0.047,
            "#e4e6d4",
          );
          part(
            this.lamps,
            cars * 6 + 2 + i,
            side * 0.64,
            0.72,
            length * 0.496,
            0.37,
            0.084,
            0.047,
            !a.stall && (a.acceleration < -0.85 || a.speed < 0.14)
              ? "#ff503e"
              : "#9a2925",
          );
          part(
            this.lamps,
            cars * 6 + 4 + i,
            side * 0.82,
            0.73,
            length * 0.49,
            0.085,
            0.066,
            0.047,
            side === indicator ? "#ffbb46" : "#823e22",
          );
          for (let j = 0; j < 2; j++)
            part(
              this.wheels,
              cars * 4 + i * 2 + j,
              side * 0.836,
              0.333,
              (j === 0 ? -1 : 1) * length * 0.3,
              0.25,
              0.665,
              0.665,
              null,
              -a.distance / 0.333,
              0,
              j === 0 ? steer : 0,
            );
        }
        cars++;
      }
    }
    uploadInstances(this.contacts);
    this.detailed.end();
    for (const [mesh, parts, pedestrian] of this.batches) {
      const count = parts * (pedestrian ? people : cars);
      mesh.count = count;
      uploadInstances(mesh);
    }
  }
  dispose() {
    this.group.removeFromParent();
    this.contacts.dispose();
    this.contacts.geometry.dispose();
    this.contacts.material.dispose();
    this.detailed.dispose();
    for (const [mesh] of this.batches) mesh.dispose();
    this.signals.dispose();
    this.bodyShape.dispose();
    this.cabinShape.dispose();
    this.wheelShape.dispose();
    this.enamel.dispose();
    this.glass.dispose();
    this.rims.dispose();
    this.box.dispose();
    this.sphere.dispose();
    this.material.dispose();
    this.lensMaterial.dispose();
  }
}
