import trim from "./sedan-rear-v1.json";
import {
  Box3,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Euler,
  Quaternion,
  MeshBasicMaterial,
  SphereGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Texture,
  Vector3,
  type Material,
} from "three";
import sedanFinish from "../../../public/realworld/studio/sedan-finish.json";
import {
  passengerWheelOffset,
  playerProfile,
  type PlayerProfile,
} from "./player-vehicle";
import type { PlayerClass } from "./player-vehicle";
import { enhancedAssetsEnabled, loadTripo, tripoAsset } from "./tripo-assets";

function release(root: Object3D) {
  const materials = new Set<Material>(),
    textures = new Set<Texture>();
  root.traverse((node) => {
    if (node instanceof Mesh) {
      node.geometry.dispose();
      for (const m of Array.isArray(node.material)
        ? node.material
        : [node.material])
        materials.add(m);
    }
  });
  for (const m of materials) {
    for (const v of Object.values(m)) if (v instanceof Texture) textures.add(v);
    m.dispose();
  }
  textures.forEach((t) => {
    t.dispose();
    t.image?.close?.();
  });
  root.removeFromParent();
}

// The trim is ray-fitted to the high-detail sedan in its original local
// coordinates. One opaque draw, no extra textures or collision extent.
function rearTrim() {
  const geometry = new BufferGeometry();
  const palette = trim.colors.map((hex) => new Color("#" + hex));
  const positions: number[] = [],
    colors: number[] = [];
  for (const [a, b, c, material] of trim.faces) {
    for (const i of [a, b, c]) {
      positions.push(...trim.points[i]);
      palette[material].toArray(colors, colors.length);
    }
  }
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new Mesh(
    geometry,
    new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.31,
      metalness: 0.48,
    }),
  );
  mesh.name = "sedan rear trim";
  return mesh;
}

export class PlayerModel {
  status: "loading" | "ready" | "fallback" = "loading";
  private generation = 0;
  private detail?: Group;
  private joint?: Group;
  private chassis?: Object3D;
  private wheels: { part: Object3D; steers: boolean; radius: number }[] = [];
  private lamps: MeshStandardMaterial[] = [];
  private braking = false;
  private lights: {
    mesh: Mesh;
    side: number;
    type: "head" | "tail" | "indicator";
  }[] = [];
  private readonly rotation = new Euler(0, 0, 0, "YXZ");
  private readonly orientation = new Quaternion();
  private selected?: PlayerClass;
  constructor(
    private readonly root: Group,
    private readonly fallback: Group,
  ) {
    this.select("sedan");
  }
  select(id: PlayerClass) {
    if (id === this.selected && this.status !== "fallback") return;
    const token = ++this.generation,
      p = playerProfile(id);
    this.selected = id;
    this.removeDetail();
    this.fallback.visible = true;
    this.fallback.scale.set(
      p.width / 1.82,
      p.bodyLength / 4.55,
      p.height / 1.49,
    );
    this.status = "loading";
    void (async () => {
      const { GLTFLoader } =
        await import("three/examples/jsm/loaders/GLTFLoader.js");
      if (this.generation !== token) return;
      const loader = new GLTFLoader();
      const fallback = () =>
        loader.loadAsync(`/realworld/mobility/${id}/model.gltf`);
      let useStudioFinish = false;
      const model = () =>
        id === "sedan" && enhancedAssetsEnabled
          ? loader
              .loadAsync("/realworld/mobility/sedan-detail/model.gltf")
              .then((result) => {
                useStudioFinish = true;
                return result;
              })
              .catch(fallback)
          : fallback();
      const { scene } = await (id === "sedan" && tripoAsset(id)
        ? loadTripo(id).catch(model)
        : model());
      if (this.generation !== token) {
        release(scene);
        return;
      }
      this.install(scene, p, useStudioFinish);
      this.status = "ready";
      this.fallback.visible = false;
    })().catch(() => {
      if (token === this.generation) this.status = "fallback";
    });
  }
  private install(scene: Group, p: PlayerProfile, useStudioFinish: boolean) {
    const bounds = new Box3().setFromObject(scene),
      size = bounds.getSize(new Vector3()),
      center = bounds.getCenter(new Vector3());
    const detail = new Group();
    this.detail = detail;
    this.root.add(detail);
    const sx = p.width / size.x,
      sy = p.height / size.y,
      sz = p.length / size.z;
    // Scene +Z is forward; simulation -Z is forward. The ego origin is the tractor centre.
    const centerZ = p.trailer
      ? bounds.max.z - p.bodyLength / (2 * sz)
      : center.z;
    const align = (g: Group) => {
      g.rotation.y = Math.PI;
      g.scale.set(sx, sy, sz);
      g.position.set(center.x * sx, -bounds.min.y * sy, centerZ * sz);
    };
    if (useStudioFinish) scene.add(rearTrim());
    align(scene);
    detail.add(scene);
    if (p.trailer) {
      const joint = new Group(),
        back = new Group();
      align(back);
      for (const node of [...scene.children])
        if (node.name.startsWith("trailer_")) back.add(node);
      joint.position.y =
        Math.max(
          0,
          (scene.getObjectByName("trailer_body")?.position.y ?? 1.25) -
            bounds.min.y,
        ) * sy;
      back.position.y -= joint.position.y;
      joint.position.z = p.trailer.hitchBack;
      back.position.z -= p.trailer.hitchBack;
      joint.add(back);
      detail.add(joint);
      this.joint = joint;
    }
    const suspension = new Group();
    suspension.position.set(center.x, bounds.min.y + 0.7 / sy, centerZ);
    for (const child of [...scene.children]) {
      if (/^wheel_/.test(child.name)) continue;
      child.position.sub(suspension.position);
      suspension.add(child);
    }
    scene.add(suspension);
    this.chassis = suspension;
    const lens = new SphereGeometry(1, 8, 5);
    for (const side of [-1, 1]) {
      for (const type of ["head", "tail", "indicator"] as const) {
        const front = type === "head",
          joint = front ? undefined : this.joint;
        const bulb = new Mesh(
          lens,
          new MeshBasicMaterial({
            color:
              type === "indicator" ? 0xffa323 : front ? 0xffecc9 : 0xfa4023,
          }),
        );
        bulb.scale.set(
          p.width * (type === "indicator" ? 0.027 : 0.045),
          0.039,
          0.026,
        );
        bulb.position.set(
          side * p.width * (type === "indicator" ? 0.415 : 0.345),
          Math.min(1.16, p.height * 0.46) - (joint?.position.y ?? 0),
          front
            ? -p.bodyLength * 0.496
            : (p.trailer?.tail ?? p.bodyLength * 0.497),
        );
        bulb.visible = false;
        (joint ?? detail).add(bulb);
        this.lights.push({ mesh: bulb, type, side });
      }
    }
    detail.traverse((node) => {
      if (/^(trailer_)?wheel_(?:[FMR]|[0-9]+)[LR]?$/.test(node.name)) {
        node.position.x += passengerWheelOffset(
          p.id,
          node.position.x,
          center.x,
        );
        node.rotation.order = "YXZ";
        this.wheels.push({
          part: node,
          steers: /^wheel_F/.test(node.name),
          radius: Math.max(0.12, (node.position.y - bounds.min.y) * sy),
        });
      }
      if (node instanceof Mesh) {
        node.castShadow = true;
        node.receiveShadow = true;
        for (const material of Array.isArray(node.material)
          ? node.material
          : [node.material]) {
          if (!(material instanceof MeshStandardMaterial)) continue;
          if (useStudioFinish && Object.hasOwn(sedanFinish, material.name)) {
            const finish =
              sedanFinish[material.name as keyof typeof sedanFinish];
            material.roughness = finish.roughness;
            material.metalness = finish.metalness;
          }
          if (
            /^(lamp_red|light_rear)$/.test(material.name) &&
            !this.lamps.includes(material)
          ) {
            material.emissive.setHex(0xa51b11);
            this.lamps.push(material);
          }
        }
      }
    });
  }
  /** Use the visible lamp pair, including the articulated trailer's transform. */
  sampleTailLights(pair: Vector3[]) {
    if (!this.root.visible) return 0;
    let count = 0;
    for (const { mesh, type } of this.lights) {
      if (type !== "tail" || !mesh.visible) continue;
      mesh.getWorldPosition(pair[count++]);
    }
    return count === 2 ? (this.braking ? 1 : 0.38) : 0;
  }

  animate(
    steer: number,
    travel: number,
    swing: number,
    acceleration: number,
    speed: number,
    p: PlayerProfile,
    dt: number,
    braking: boolean,
    trailer: { yaw: number; pitch: number; roll: number } | null,
    signal: number,
    seconds: number,
    night: number,
  ) {
    for (const w of this.wheels) {
      w.part.rotation.x = travel / w.radius;
      w.part.rotation.y = w.steers ? -steer : 0;
    }
    if (this.joint) {
      if (trailer) {
        this.rotation.set(trailer.pitch, -trailer.yaw, trailer.roll, "YXZ");
        this.joint.quaternion
          .copy(this.root.quaternion)
          .invert()
          .multiply(this.orientation.setFromEuler(this.rotation));
      } else this.joint.rotation.y = swing;
    }
    this.braking = braking;
    const blink = Math.floor(seconds * 2.8) % 2 === 0;
    for (const { mesh, type, side } of this.lights)
      mesh.visible =
        type === "indicator"
          ? blink && Math.sign(signal) === side
          : type === "head"
            ? night > 0.08
            : braking || night > 0.08;
    for (const lamp of this.lamps)
      lamp.emissiveIntensity = braking ? 1.6 : 0.13;
    if (this.chassis) {
      const gain = -Math.expm1(-9 * dt),
        lateral = (speed * speed * Math.tan(steer)) / p.wheelbase;
      const roll =
        p.id === "motorcycle"
          ? Math.max(-0.48, Math.min(0.48, Math.atan(lateral / 9.81)))
          : Math.max(-0.045, Math.min(0.045, -lateral * 0.004));
      this.chassis.rotation.z += (roll - this.chassis.rotation.z) * gain;
      const pitch = Math.max(-0.029, Math.min(0.029, -acceleration * 0.004));
      this.chassis.rotation.x += (pitch - this.chassis.rotation.x) * gain;
    }
  }
  private removeDetail() {
    if (this.detail) release(this.detail);
    this.detail = undefined;
    this.joint = undefined;
    this.chassis = undefined;
    this.wheels = [];
    this.lamps = [];
    this.lights = [];
  }
  dispose() {
    this.generation++;
    this.removeDetail();
  }
}
