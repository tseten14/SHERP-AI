import { passengerWheelOffset } from "./player-vehicle";
import { uploadInstances } from "./instance-upload";
import { enhancedAssetsEnabled, loadTripo, tripoAsset } from "./tripo-assets";
import sedanFinish from "../../../public/realworld/studio/sedan-finish.json";
import {
  AnimationMixer,
  Box3,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Object3D,
  ShaderChunk,
  Vector3,
  type AnimationAction,
  type AnimationClip,
  type Material,
  type Raycaster,
  type Texture,
} from "three";
import {
  fleet,
  parkingLimit,
  vehicleLimit,
  type FleetClass,
  type Population,
} from "./population";

type PersonModel = "pedestrian" | "walker" | "hiker";
type Model = FleetClass | PersonModel | "distance";
const isPerson = (model: Model): model is PersonModel =>
  model === "pedestrian" || model === "walker" || model === "hiker";
function personModel(id: number): PersonModel {
  return (["pedestrian", "walker", "hiker"] as const)[Math.abs(id) % 3];
}
export type ActorPose = {
  id: number;
  model?: FleetClass;
  kind: "pedestrian" | "van" | "car";
  x: number;
  z: number;
  speed: number;
  yaw: number;
  distance: number;
  acceleration: number;
  turnRate: number;
  indicator?: number;
  stall?: boolean;
};
type Template = {
  scene: Group;
  clips: AnimationClip[];
  cloneSkeleton: (s: Object3D) => Object3D;
};
const wheelName = /^(trailer_)?wheel_(?:[FMR]|[0-9]+)[LR]?$/;
const paint = [
  "#b8b5a9",
  "#343b41",
  "#829398",
  "#944737",
  "#405872",
  "#d1cfc5",
  "#586256",
  "#7b7573",
];
const color = new Color();
const pose = new Object3D(),
  base = new Matrix4(),
  axleFrame = new Matrix4(),
  wheel = new Object3D(),
  temp = new Matrix4(),
  shift = new Matrix4();

function disposeTemplate(t: Template) {
  const materials = new Set<Material>(),
    textures = new Set<Texture>();
  t.scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    for (const m of Array.isArray(object.material)
      ? object.material
      : [object.material])
      materials.add(m);
  });
  for (const m of materials) {
    for (const v of Object.values(m))
      if (v && typeof v === "object" && v.isTexture) textures.add(v);
    m.dispose();
  }
  for (const texture of textures) {
    texture.dispose();
    if (typeof texture.image?.close === "function") texture.image.close();
  }
}

// A streamed window can replace its GPU instances synchronously and reuse downloaded assets.
const library = new Map<Model, Promise<Template>>();
let users = 0,
  eviction: ReturnType<typeof setTimeout> | undefined;
function acquire() {
  users++;
  if (eviction) clearTimeout(eviction);
}
function release() {
  if (--users) return;
  eviction = setTimeout(() => {
    if (users) return;
    for (const entry of library.values())
      void entry.then(disposeTemplate, () => {});
    library.clear();
  }, 1200);
}
function load(model: Model) {
  const cached = library.get(model);
  if (cached) return cached;
  const entry = (async (): Promise<Template> => {
    const { GLTFLoader } =
      await import("three/examples/jsm/loaders/GLTFLoader.js");
    const fallback = () => new GLTFLoader().loadAsync(
      model === "distance"
        ? "/realworld/mobility/distance.gltf"
        : "/realworld/mobility/" + model + "/model.gltf",
    );
    const bundled = () =>
      model === "sedan" && enhancedAssetsEnabled
        ? new GLTFLoader()
            .loadAsync("/realworld/mobility/sedan-detail/model.gltf")
            .then((result) => {
              result.scene.traverse((node) => {
                if (!(node instanceof Mesh)) return;
                for (const material of Array.isArray(node.material)
                  ? node.material
                  : [node.material]) {
                  if (
                    material instanceof MeshStandardMaterial &&
                    Object.hasOwn(sedanFinish, material.name)
                  ) {
                    const finish =
                      sedanFinish[material.name as keyof typeof sedanFinish];
                    material.roughness = finish.roughness;
                    material.metalness = finish.metalness;
                  }
                }
              });
              return result;
            })
            .catch(fallback)
        : fallback();
    const gltf = await (
      (model === "sedan" || model === "pedestrian") && tripoAsset(model)
        ? loadTripo(model).catch(bundled)
        : bundled()
    );
    const skeleton = isPerson(model)
      ? await import("three/examples/jsm/utils/SkeletonUtils.js")
      : undefined;
    // Modern Three.js exports clone directly. The project's historical declaration nests it.
    const cloneSkeleton =
      (skeleton as unknown as { clone?: Template["cloneSkeleton"] } | undefined)
        ?.clone ?? ((s: Object3D) => s.clone());
    gltf.scene.updateMatrixWorld(true);
    return { scene: gltf.scene, clips: gltf.animations, cloneSkeleton };
  })();
  library.set(model, entry);
  entry.catch(() => {
    if (library.get(model) === entry) library.delete(model);
  });
  return entry;
}

function lampCorners(type: FleetClass) {
  const [length, width, height] = fleet[type];
  return [-1, 1].flatMap((end) =>
    [-1, 1].map(
      (side) =>
        new Vector3(
          side * width * 0.38,
          Math.min(1.05, height * 0.48),
          end * length * 0.49,
        ),
    ),
  );
}
const cornerCache = new Map(
  (Object.keys(fleet) as FleetClass[]).map((type) => [type, lampCorners(type)]),
);
function braking(a: ActorPose) {
  return !a.stall && (a.acceleration < -0.65 || a.speed < 0.14);
}
export function signalling(
  a: Pick<ActorPose, "stall" | "turnRate" | "indicator">,
  seconds: number,
) {
  if (a.stall || Math.floor(seconds * 2.8) % 2 !== 0) return 0;
  return Math.sign(
    a.indicator || (Math.abs(a.turnRate) > 0.12 ? a.turnRate : 0),
  );
}
class VehicleBatch {
  readonly group = new Group();
  private readonly pieces: {
    mesh: InstancedMesh;
    matrix: Matrix4;
    hub?: Vector3;
    radius: number;
    trackOffset: number;
    front: boolean;
    paint: boolean;
    lamp: "head" | "tail" | null;
  }[] = [];
  private readonly materials: Material[] = [];
  private readonly fit = new Matrix4();
  readonly ids: number[] = [];
  readonly lampAnchors: Vector3[] = [];
  hasHeadlamp = false;
  hasTailLamp = false;
  constructor(
    readonly model: FleetClass,
    template: Template,
  ) {
    const bounds = new Box3().setFromObject(template.scene),
      size = bounds.getSize(new Vector3());
    const [length, width, height] = fleet[model];
    this.fit
      .makeRotationY(Math.PI)
      .scale(new Vector3(width / size.x, height / size.y, length / size.z))
      .multiply(
        new Matrix4().makeTranslation(
          -(bounds.min.x + bounds.max.x) / 2,
          -bounds.min.y,
          -(bounds.min.z + bounds.max.z) / 2,
        ),
      );
    const targets = lampCorners(model),
      scores = targets.map(() => Infinity);
    this.lampAnchors = targets.map((v) => v.clone());
    template.scene.traverse((obj) => {
      if (!(obj instanceof Mesh) || Array.isArray(obj.material)) return;
      let node: Object3D | null = obj;
      while (node && !wheelName.test(node.name)) node = node.parent;
      const hub = node?.getWorldPosition(new Vector3());
      const paint = /^(paint|paint_body)$/.test(obj.material.name) && model !== "taxi";
      const lamp = /light_front|headlamp/.test(obj.material.name)
        ? "head"
        : /light_rear|lamp_red|^red$/.test(obj.material.name)
          ? "tail"
          : null;
      if (!hub) {
        this.hasHeadlamp ||= lamp === "head";
        this.hasTailLamp ||= lamp === "tail";
        const positions = obj.geometry.getAttribute("position"),
          point = new Vector3();
        for (let i = 0; i < positions.count; i++) {
          point
            .fromBufferAttribute(positions, i)
            .applyMatrix4(obj.matrixWorld)
            .applyMatrix4(this.fit);
          for (let j = 0; j < 4; j++) {
            const target = targets[j];
            if (point.x * target.x < 0 || point.z * target.z < 0) continue;
            const measured = lamp === (j < 2 ? "head" : "tail");
            const score =
              point.distanceToSquared(target) + (measured ? 0 : length);
            if (score < scores[j]) {
              scores[j] = score;
              this.lampAnchors[j].copy(point);
            }
          }
        }
      }
      let mat = obj.material;
      if ((paint || lamp) && mat instanceof MeshStandardMaterial) {
        mat = mat.clone();
        if (paint) mat.color.set(0xffffff);
        if (lamp) {
          mat.color.set(0xffffff);
          mat.emissive.set(0xffffff);
          mat.emissiveIntensity = 0.85;
          mat.onBeforeCompile = (shader: { fragmentShader: string }) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              "#include <emissivemap_fragment>",
              "#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\n totalEmissiveRadiance *= vColor.rgb;\n#endif",
            );
          };
        }
        this.materials.push(mat);
      }
      const mesh = new InstancedMesh(obj.geometry, mat, 32);
      mesh.name = model + " " + obj.name;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      this.group.add(mesh);
      this.pieces.push({
        mesh,
        matrix: obj.matrixWorld.clone(),
        hub,
        trackOffset: hub ? passengerWheelOffset(model, hub.x, (bounds.min.x + bounds.max.x) / 2) : 0,
        radius: Math.max(
          0.13,
          hub ? ((hub.y - bounds.min.y) * height) / size.y : 0.33,
        ),
        front: node?.name.startsWith("wheel_F") ?? false,
        paint,
        lamp,
      });
    });
  }
  begin() {
    this.ids.length = 0;
  }
  write(
    a: ActorPose,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    roll: number,
    night: boolean,
  ) {
    const slot = this.ids.length;
    this.ids.push(a.id);
    const dive = Math.max(-0.035, Math.min(0.035, a.acceleration * 0.004)),
      lean = Math.max(-0.045, Math.min(0.045, a.turnRate * a.speed * 0.009));
    pose.position.set(x, y, z);
    pose.rotation.set(pitch + dive, -yaw, roll + lean, "YXZ");
    pose.updateMatrix();
    base.multiplyMatrices(pose.matrix, this.fit);
    pose.rotation.set(pitch, -yaw, roll, "YXZ");
    pose.updateMatrix();
    axleFrame.multiplyMatrices(pose.matrix, this.fit);
    for (const p of this.pieces) {
      temp.copy(p.hub ? axleFrame : base);
      if (p.hub) {
        const h = p.hub,
          steer = p.front
            ? -Math.atan2(
                a.turnRate * Math.min(4, fleet[this.model][0] * 0.6),
                Math.max(1.1, a.speed),
              )
            : 0;
        wheel.position.set(h.x + p.trackOffset, h.y, h.z);
        wheel.rotation.set(a.distance / p.radius, steer, 0, "YXZ");
        wheel.updateMatrix();
        temp
          .multiply(wheel.matrix)
          .multiply(shift.makeTranslation(-h.x, -h.y, -h.z));
      }
      p.mesh.setMatrixAt(slot, temp.multiply(p.matrix));
      if (p.paint)
        p.mesh.setColorAt(
          slot,
          color.set(paint[Math.abs(a.id) % paint.length]),
        );
      if (p.lamp)
        p.mesh.setColorAt(
          slot,
          color.set(
            p.lamp === "head"
              ? night
                ? "#fff3c7"
                : "#adae9e"
              : braking(a)
                ? "#ff4229"
                : night
                  ? "#d3261d"
                  : "#8d261d",
          ),
        );
    }
  }
  end() {
    this.group.visible = this.ids.length > 0;
    for (const p of this.pieces) {
      p.mesh.count = this.ids.length;
      uploadInstances(p.mesh);
    }
  }
  pick(ray: Raycaster) {
    if (!this.ids.length) return;
    for (const p of this.pieces)
      (
        p.mesh as InstancedMesh & { computeBoundingSphere(): void }
      ).computeBoundingSphere();
    const hit = ray.intersectObjects(this.group.children, false)[0];
    if (hit?.instanceId !== undefined)
      return { distance: hit.distance, id: this.ids[hit.instanceId] };
  }
  dispose() {
    for (const p of this.pieces) p.mesh.dispose();
    for (const m of this.materials) m.dispose();
  }
}

/** One reduced, vertex-coloured silhouette per class at street-block distances. */
class DistantFleet {
  readonly group = new Group();
  private readonly types = new Map<
    FleetClass,
    { mesh: InstancedMesh; fit: Matrix4; ids: number[] }
  >();
  private readonly finish = new MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.2,
    roughness: 0.54,
  });
  constructor(t: Template) {
    this.finish.onBeforeCompile = (shader) => {
      shader.vertexShader =
        "attribute float _paint;\n" +
        shader.vertexShader.replace(
          "#include <color_vertex>",
          ShaderChunk.color_vertex.replace(
            "vColor.rgb *= instanceColor.rgb;",
            "vColor.rgb *= mix(vec3(1.0),instanceColor.rgb,_paint);",
          ),
        );
    };
    t.scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const type = object.name as FleetClass;
      if (!fleet[type]) return;
      const [l, w, h] = fleet[type],
        bounds = new Box3().setFromObject(object),
        size = bounds.getSize(new Vector3()),
        center = bounds.getCenter(new Vector3());
      const fit = new Matrix4()
        .makeRotationY(Math.PI)
        .scale(new Vector3(w / size.x, h / size.y, l / size.z))
        .multiply(
          new Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z),
        )
        .multiply(object.matrixWorld);
      const mesh = new InstancedMesh(
        object.geometry,
        this.finish,
        2 * vehicleLimit + parkingLimit,
      );
      mesh.name = type + " silhouette";
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      this.types.set(type, { mesh, fit, ids: [] });
      this.group.add(mesh);
    });
  }
  begin() {
    for (const b of this.types.values()) b.ids.length = 0;
  }
  write(
    a: ActorPose,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    roll: number,
  ) {
    const b = this.types.get(a.model ?? "sedan");
    if (!b) return false;
    const i = b.ids.length;
    b.ids.push(a.id);
    pose.position.set(x, y, z);
    pose.rotation.set(pitch, -yaw, roll, "YXZ");
    pose.updateMatrix();
    b.mesh.setMatrixAt(i, temp.multiplyMatrices(pose.matrix, b.fit));
    b.mesh.setColorAt(i, color.set(paint[Math.abs(a.id) % paint.length]));
    return true;
  }
  end() {
    for (const b of this.types.values()) {
      b.mesh.count = b.ids.length;
      b.mesh.visible = !!b.ids.length;
      uploadInstances(b.mesh);
    }
  }
  pick(ray: Raycaster) {
    let nearest: { distance: number; id: number } | undefined;
    for (const b of this.types.values()) {
      if (!b.ids.length) continue;
      (
        b.mesh as InstancedMesh & { computeBoundingSphere(): void }
      ).computeBoundingSphere();
      const h = ray.intersectObject(b.mesh, false)[0];
      if (
        h?.instanceId !== undefined &&
        (!nearest || h.distance < nearest.distance)
      )
        nearest = { distance: h.distance, id: b.ids[h.instanceId] };
    }
    return nearest;
  }
  dispose() {
    for (const b of this.types.values()) b.mesh.dispose();
    this.finish.dispose();
  }
}

class Walker {
  readonly group = new Group();
  private readonly mixer: AnimationMixer;
  private readonly walk?: AnimationAction;
  private readonly idle?: AnimationAction;
  private lastPose = -Infinity;
  constructor(t: Template) {
    const rig = t.cloneSkeleton(t.scene),
      bounds = new Box3().setFromObject(rig),
      center = bounds.getCenter(new Vector3()),
      h = Math.max(0.1, bounds.max.y - bounds.min.y);
    this.mixer = new AnimationMixer(rig);
    const clip = (name: string) => t.clips.find((c) => c.name === name);
    const walk = clip("walk"),
      idle = clip("idle");
    if (walk) this.walk = this.mixer.clipAction(walk).play();
    if (idle) this.idle = this.mixer.clipAction(idle).play();
    const alignment = new Group();
    alignment.rotation.y = Math.PI;
    alignment.scale.setScalar(1.73 / h);
    rig.position.sub(new Vector3(center.x, bounds.min.y, center.z));
    alignment.add(rig);
    this.group.add(alignment);
    rig.traverse((o) => {
      if (o instanceof Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
      }
    });
  }
  write(
    a: ActorPose,
    x: number,
    y: number,
    z: number,
    yaw: number,
    clock: number,
    frameTime: number,
    poseInterval: number,
  ) {
    this.group.position.set(x, y, z);
    this.group.rotation.y = -yaw;
    const actorChanged = this.group.userData.actorId !== a.id;
    this.group.userData.actorId = a.id;
    if (!actorChanged && frameTime - this.lastPose < poseInterval) return;
    this.lastPose = frameTime;
    const blend = Math.min(1, a.speed / 0.65),
      phase = (Math.abs(a.id) * 0.337) % 1;
    // Both clips stay in the original armature. Distance drives gait; a halted foot cannot slide.
    if (this.walk) {
      this.walk.time =
        ((a.distance / 1.4 + phase) % 1) * this.walk.getClip().duration;
      this.walk.setEffectiveWeight(blend);
    }
    if (this.idle) {
      this.idle.time = (clock + phase * 3) % this.idle.getClip().duration;
      this.idle.setEffectiveWeight(1 - blend);
    }
    this.mixer.update(0);
    if (actorChanged) this.group.scale.setScalar(0.96 + phase * 0.09);
  }
  dispose() {
    const rig = this.mixer.getRoot() as Object3D;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(rig);
    rig.traverse((object) => {
      const skeleton = (
        object as Object3D & { skeleton?: { dispose?: () => void } }
      ).skeleton;
      skeleton?.dispose?.();
    });
  }
}

/** Supplemental emitters use authored surface points on loaded detailed assets. */
class VehicleLamps {
  private readonly transform = new Object3D();
  readonly mesh = new InstancedMesh(
    new SphereGeometry(0.5, 8, 4),
    new MeshBasicMaterial(),
    (2 * vehicleLimit + parkingLimit) * 4,
  );
  constructor() {
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.name = "Vehicle indicators and running lights";
  }
  write(
    a: ActorPose,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    roll: number,
    clock: number,
    night: boolean,
    batch?: VehicleBatch,
  ) {
    if (a.stall) return;
    const indicator = signalling(a, clock),
      brake = braking(a);
    if (!indicator && !night && !brake) return;
    const points = batch?.lampAnchors ?? cornerCache.get(a.model ?? "sedan")!;
    pose.position.set(x, y, z);
    pose.rotation.set(pitch, -yaw, roll, "YXZ");
    pose.updateMatrix();
    for (let i = 0; i < 4; i++) {
      const front = i < 2,
        side = i % 2 ? 1 : -1;
      const active =
        side === indicator
          ? "#ffac23"
          : front
            ? night && !batch?.hasHeadlamp
              ? "#fff1c6"
              : null
            : !batch?.hasTailLamp && (brake || night)
              ? brake
                ? "#fc301f"
                : "#ad241d"
              : null;
      if (!active) continue;
      const at = points[i];
      this.transform.position.set(at.x, at.y, at.z + (front ? -0.018 : 0.018));
      this.transform.scale.set(0.14, 0.078, 0.095);
      this.transform.updateMatrix();
      const index = this.mesh.count++;
      this.mesh.setMatrixAt(
        index,
        temp.multiplyMatrices(pose.matrix, this.transform.matrix),
      );
      this.mesh.setColorAt(index, color.set(active));
    }
  }
  end() {
    this.mesh.visible = !!this.mesh.count;
    uploadInstances(this.mesh);
  }
  dispose() {
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const budgets = {
  economy: { cars: 5, people: 2, radius: 58 },
  adaptive: { cars: 14, people: 5, radius: 105 },
  full: { cars: 30, people: 10, radius: 165 },
} as const;
export class DetailedMobility {
  readonly group = new Group();
  private readonly cars = new Map<FleetClass, VehicleBatch>();
  private readonly lamps = new VehicleLamps();
  private readonly walkers = new Map<PersonModel, Walker[]>();
  private readonly activeWalkers: Walker[] = [];
  private readonly templates = new Map<PersonModel, Template>();
  private distant?: DistantFleet;
  private readonly pending = new Map<Model, number>();
  private loading = false;
  private readonly selected = new Set<number>();
  private lastSelection = -Infinity;
  private selectionQuality?: Population["animation"];
  private selectionX = 0;
  private selectionZ = 0;
  private frameTime = 0;
  private viewX = 0;
  private viewZ = 0;
  private closed = false;
  private people = 0;
  constructor(private readonly invalidate: () => void) {
    acquire();
    this.group.name = "Authored street actors";
    this.group.add(this.lamps.mesh);
  }
  async preload() {
    const models: Model[] = [
      "distance", "pedestrian", "walker", "hiker",
      ...(Object.keys(fleet) as FleetClass[]),
    ];
    await Promise.allSettled(models.map(async (model) => {
      this.install(model, await load(model));
    }));
    if (this.closed) return;
    // Prime one reusable rig per skeleton for the offline upload pass.
    // Later actors can take it without cloning or binding clips mid-drive.
    for (const [kind, template] of this.templates) {
      if (this.walkers.get(kind)?.length) continue;
      const walker = new Walker(template);
      walker.group.visible = false;
      this.walkers.set(kind, [walker]);
      this.group.add(walker.group);
    }
  }
  private install(model: Model, template: Template) {
    if (this.closed) return;
    if (model === "distance") {
      if (this.distant) return;
      this.distant = new DistantFleet(template);
      this.group.add(this.distant.group);
    } else if (isPerson(model)) this.templates.set(model, template);
    else if (!this.cars.has(model)) {
      const batch = new VehicleBatch(model, template);
      this.cars.set(model, batch);
      this.group.add(batch.group);
    }
    this.invalidate();
  }
  private request(model: Model) {
    if (
      this.closed ||
      (this.pending.get(model) ?? 0) > Date.now() ||
      (model === "distance"
        ? this.distant
        : isPerson(model)
          ? this.templates.has(model)
          : this.cars.has(model))
    )
      return;
    // Let the distance silhouettes warm up alongside one near asset. Avoid
    // parsing an entire cluster of visible classes on the same drive frame.
    if (model !== "distance" && this.loading) return;
    if (model !== "distance") this.loading = true;
    this.pending.set(model, Infinity);
    void load(model)
      .then((template) => this.install(model, template))
      .catch(() => {
        this.pending.set(model, Date.now() + 30_000);
      })
      .finally(() => {
        if (model !== "distance") this.loading = false;
      });
  }
  begin(
    actors: readonly ActorPose[],
    x: number,
    z: number,
    quality: Population["animation"],
    heightAboveGround = 0,
  ) {
    const budget = budgets[quality];
    this.frameTime = performance.now();
    this.viewX = x;
    this.viewZ = z;
    for (const b of this.cars.values()) b.begin();
    this.people = 0;
    this.lamps.mesh.count = 0;
    for (const w of this.activeWalkers) w.group.visible = false;
    this.activeWalkers.length = 0;
    this.distant?.begin();
    if (actors.some((a) => a.kind !== "pedestrian")) this.request("distance");
    // Membership changes much less often than rendered positions. Keep interpolating
    // every actor below, and only rescore the nearby model budget periodically.
    if (
      this.frameTime - this.lastSelection < 80 &&
      quality === this.selectionQuality &&
      (x - this.selectionX) ** 2 + (z - this.selectionZ) ** 2 < 3 ** 2
    )
      return;
    this.lastSelection = this.frameTime;
    this.selectionQuality = quality;
    this.selectionX = x;
    this.selectionZ = z;
    const prior = this.selected,
      nearby = actors
        .map((a) => ({
          a,
          dist: (a.x - x) ** 2 + (a.z - z) ** 2 + heightAboveGround ** 2,
        }))
        .filter(
          ({ a, dist }) =>
            dist < (budget.radius * (prior.has(a.id) ? 1.12 : 1)) ** 2,
        )
        .sort(
          (a, b) =>
            a.dist * (prior.has(a.a.id) ? 0.87 : 1) -
            b.dist * (prior.has(b.a.id) ? 0.87 : 1),
        );
    prior.clear();
    let people = 0,
      cars = 0;
    for (const { a } of nearby) {
      const ped = a.kind === "pedestrian",
        model = ped ? personModel(a.id) : (a.model ?? "sedan");
      if (ped ? people >= budget.people : cars >= budget.cars) continue;
      this.request(model);
      if (ped) people++;
      else cars++;
      this.selected.add(a.id);
    }
  }
  write(
    a: ActorPose,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    roll: number,
    clock: number,
    night: boolean,
  ) {
    if (a.kind !== "pedestrian") {
      const batch = this.selected.has(a.id)
        ? this.cars.get(a.model ?? "sedan")
        : undefined;
      if (batch) batch.write(a, x, y, z, yaw, pitch, roll, night);
      else if (!this.distant?.write(a, x, y, z, yaw, pitch, roll)) return false;
      this.lamps.write(a, x, y, z, yaw, pitch, roll, clock, night, batch);
      return true;
    }
    if (!this.selected.has(a.id)) return false;
    {
      const kind = personModel(a.id),
        t = this.templates.get(kind);
      if (!t) return false;
      const pool = this.walkers.get(kind) ?? [];
      let w = pool.find((v) => v.group.userData.actorId === a.id);
      w ??= pool.find(
        (v) => !v.group.visible && !this.selected.has(v.group.userData.actorId),
      );
      if (!w) {
        w = new Walker(t);
        pool.push(w);
        this.walkers.set(kind, pool);
        this.group.add(w.group);
      }
      w.group.visible = true;
      // Root motion stays interpolated at frame rate. Sample distant joints at 30 Hz.
      const distanceSquared = (x - this.viewX) ** 2 + (z - this.viewZ) ** 2;
      const interval = distanceSquared > 30 ** 2 ? 31 : 0;
      w.write(a, x, y, z, yaw, clock, this.frameTime, interval);
      this.activeWalkers.push(w);
      this.people++;
      return true;
    }
  }
  end() {
    for (const b of this.cars.values()) b.end();
    this.distant?.end();
    this.lamps.end();
  }
  pick(ray: Raycaster) {
    let nearest = this.distant?.pick(ray);
    for (const b of this.cars.values()) {
      const h = b.pick(ray);
      if (h && (!nearest || h.distance < nearest.distance)) nearest = h;
    }
    for (let i = 0; i < this.people; i++) {
      const walker = this.activeWalkers[i],
        h = ray.intersectObject(walker.group, true)[0];
      if (h && (!nearest || h.distance < nearest.distance))
        nearest = { distance: h.distance, id: walker.group.userData.actorId };
    }
    return nearest;
  }
  get diagnostics() {
    return {
      vehicleInstances: [...this.cars.values()].reduce(
        (s, b) => s + b.ids.length,
        0,
      ),
      walkingInstances: this.people,
    };
  }
  dispose() {
    this.closed = true;
    for (const b of this.cars.values()) b.dispose();
    for (const pool of this.walkers.values()) for (const w of pool) w.dispose();
    this.distant?.dispose();
    this.lamps.dispose();
    this.group.removeFromParent();
    release();
  }
}
