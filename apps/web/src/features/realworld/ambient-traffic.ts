import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  MeshStandardMaterial,
  MeshBasicMaterial,
  type Raycaster,
  Object3D,
  SphereGeometry,
} from "three";
import type { MobileObstacle } from "./mobility-contact";
import { surfaceAt } from "./terrain";
import {
  TrafficNetwork,
  signalAspect,
  type TrafficDensity,
} from "./traffic-network";
import type { World } from "./world.worker";

const paint = ["#b4c1be", "#576c7c", "#ba6149", "#dedcd3", "#495954"];
const unit = new Color();

// Procedural scenario actors. Shared materials and geometry keep the draw count bounded.
export class AmbientTraffic {
  readonly group = new Group();
  private readonly transform = new Object3D();
  private network?: TrafficNetwork;
  private readonly box = new BoxGeometry(1, 1, 1);
  private readonly sphere = new SphereGeometry(0.5, 8, 6);
  private readonly material = new MeshStandardMaterial({ roughness: 0.74 });
  private readonly bodies = new InstancedMesh(this.box, this.material, 28);
  private readonly cabins = new InstancedMesh(this.box, this.material, 28);
  private readonly wheels = new InstancedMesh(this.sphere, this.material, 112);
  private readonly walkers = new InstancedMesh(this.sphere, this.material, 20);
  private readonly heads = new InstancedMesh(this.sphere, this.material, 20);
  private readonly legs = new InstancedMesh(this.box, this.material, 40);
  private elapsed = 0;
  private readonly lensMaterial = new MeshBasicMaterial();
  private signals: InstancedMesh;
  private readonly signalPositions;
  private priorAspect = "";
  private dirty = true;
  constructor(private readonly world: World) {
    this.signalPositions = world.objects.filter(
      (item) =>
        item.category === "traffic signals" && item.geometryType === "Point",
    );
    this.signals = new InstancedMesh(
      this.sphere,
      this.lensMaterial,
      Math.max(1, this.signalPositions.length * 4),
    );
    this.signals.frustumCulled = false;
    this.group.add(this.signals);
    this.group.name = "Simulated street traffic";
    for (const mesh of [
      this.bodies,
      this.cabins,
      this.wheels,
      this.walkers,
      this.heads,
      this.legs,
    ]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }
  get actors() {
    return this.network?.actors ?? [];
  }
  forEachActor(
    visit: (
      kind: "vehicle" | "pedestrian",
      x: number,
      y: number,
      z: number,
      yaw: number,
      speed: number,
    ) => void,
  ) {
    for (const a of this.actors)
      visit(
        a.kind === "pedestrian" ? "pedestrian" : "vehicle",
        a.x,
        surfaceAt(this.world.grid, a.x, a.z) + a.edge.deck + 0.12,
        a.z,
        -a.yaw,
        a.speed,
      );
  }
  pickActor(ray: Raycaster) {
    if (!this.group.visible || !this.actors.length) return null;
    // Bound each instanced batch after motion before testing it on a click.
    // The draw path keeps frustum culling disabled for these small moving pools.
    const meshes = [
      this.bodies,
      this.cabins,
      this.wheels,
      this.walkers,
      this.heads,
      this.legs,
    ];
    for (const mesh of meshes) {
      if (
        "computeBoundingSphere" in mesh &&
        typeof mesh.computeBoundingSphere === "function"
      )
        mesh.computeBoundingSphere();
    }
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit || hit.instanceId === undefined) return null;
    const pedestrian =
      hit.object === this.walkers ||
      hit.object === this.heads ||
      hit.object === this.legs;
    const batchIndex = Math.floor(
      hit.instanceId /
        (hit.object === this.wheels ? 4 : hit.object === this.legs ? 2 : 1),
    );
    const actor = this.actors.filter(
      (a) => (a.kind === "pedestrian") === pedestrian,
    )[batchIndex];
    if (!actor) return null;
    return {
      kind: "scenario-actor",
      distance: hit.distance,
      point: [
        actor.x,
        surfaceAt(this.world.grid, actor.x, actor.z) + actor.edge.deck,
        actor.z,
      ] as [number, number, number],
      actor: {
        id: actor.id,
        kind: actor.shuttle ? "shuttle" : actor.kind,
        speed: actor.speed,
        heading: ((actor.yaw * 180) / Math.PI + 360) % 360,
      },
    };
  }
  setDensity(density: TrafficDensity) {
    if (density && !this.network)
      this.network = new TrafficNetwork(this.world.roads, this.world.objects);
    this.network?.setDensity(density);
    this.group.visible = density > 0;
    this.dirty = true;
    this.update();
  }
  step(dt: number, ego?: MobileObstacle) {
    if (!this.group.visible || !this.network) return;
    this.elapsed += dt;
    this.network.step(dt, ego);
    this.dirty = true;
  }
  refresh() {
    if (this.group.visible && this.dirty) this.update();
  }
  private update() {
    this.dirty = false;
    const seconds = this.network?.seconds ?? 0;
    const ns = signalAspect(seconds, 0, 1),
      ew = signalAspect(seconds, 1, 0);
    if (ns + ew !== this.priorAspect) {
      this.priorAspect = ns + ew;
      const colors = { red: "#ff553b", amber: "#ffce55", green: "#85e59e" };
      this.signalPositions.forEach((item, i) => {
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
      this.signals.count = this.signalPositions.length * 4;
      this.signals.instanceMatrix.needsUpdate = true;
      if (this.signals.instanceColor)
        this.signals.instanceColor.needsUpdate = true;
    }
    let cars = 0,
      people = 0;
    for (const a of this.actors) {
      const y = surfaceAt(this.world.grid, a.x, a.z) + a.edge.deck + 0.12;
      const sin = Math.sin(a.yaw),
        cos = Math.cos(a.yaw);
      const part = (
        mesh: InstancedMesh,
        i: number,
        x: number,
        h: number,
        z: number,
        w: number,
        dy: number,
        l: number,
        color: string,
      ) => {
        const t = this.transform;
        t.position.set(a.x + x * cos - z * sin, y + h, a.z + x * sin + z * cos);
        t.rotation.set(0, -a.yaw, 0);
        t.scale.set(w, dy, l);
        t.updateMatrix();
        mesh.setMatrixAt(i, t.matrix);
        mesh.setColorAt(i, unit.set(color));
      };
      if (a.kind === "pedestrian") {
        const step =
          Math.sin(this.elapsed * 6 + a.id) * Math.min(a.speed, 1) * 0.2;
        part(
          this.walkers,
          people,
          0,
          1.11,
          0,
          0.53,
          0.75,
          0.34,
          paint[a.id % 5],
        );
        part(this.heads, people, 0, 1.63, 0, 0.26, 0.31, 0.26, "#af866c");
        for (const [i, side] of [-1, 1].entries())
          part(
            this.legs,
            people * 2 + i,
            0.13 * side,
            0.42,
            side * step,
            0.16,
            0.78,
            0.18,
            "#3e4349",
          );
        people++;
      } else {
        const van = a.kind === "van";
        part(
          this.bodies,
          cars,
          0,
          0.59,
          0,
          1.78,
          0.59,
          van ? 4.7 : 4.15,
          a.shuttle ? "#d3a23f" : paint[a.id % 5],
        );
        part(
          this.cabins,
          cars,
          0,
          van ? 1.35 : 1.08,
          0.12,
          1.55,
          van ? 1.08 : 0.56,
          van ? 3.2 : 2.32,
          van ? "#bfc4bc" : "#354b55",
        );
        for (const [i, side] of [-1, 1].entries())
          for (const [j, end] of [-1, 1].entries())
            part(
              this.wheels,
              cars * 4 + i * 2 + j,
              side * 0.84,
              0.32,
              end * 1.3,
              0.23,
              0.63,
              0.63,
              "#282c2c",
            );
        cars++;
      }
    }
    for (const [mesh, count] of [
      [this.bodies, cars],
      [this.cabins, cars],
      [this.wheels, 4 * cars],
      [this.walkers, people],
      [this.heads, people],
      [this.legs, people * 2],
    ] as const) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
  dispose() {
    this.group.removeFromParent();
    for (const mesh of this.group.children as InstancedMesh[]) mesh.dispose();
    this.box.dispose();
    this.sphere.dispose();
    this.material.dispose();
    this.lensMaterial.dispose();
  }
}
