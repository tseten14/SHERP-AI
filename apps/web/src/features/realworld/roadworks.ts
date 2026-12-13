import { BoxGeometry, ConeGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import type { Coord, XY } from "./geo";
import type { MobileActor } from "./mobility-contact";

/** Optional lane closure. The visible barricade and both controllers share
 * one ground-truth footprint, including the cones at either end. */
export class Roadworks {
  readonly group = new Group();
  readonly body: MobileActor = {
    kind: "car", category: "roadblock", dimensions: [0.85, 2.5, 1.12],
    parked: true, speed: 0, yaw: 0, x: 0, z: 0, edge: { deck: 0 },
  };
  private readonly orange = new MeshStandardMaterial({ color: 0xf2671d });
  private readonly white = new MeshStandardMaterial({ color: 0xf5f3db });
  private readonly black = new MeshStandardMaterial({ color: 0x262929 });
  private readonly box = new BoxGeometry();
  private readonly cone = new ConeGeometry(0.18, 0.62, 12);

  constructor(readonly at: Coord, yaw: number) {
    this.group.name = "Simulated lane closure";
    this.body.yaw = yaw;
    this.group.rotation.y = -yaw;
    const part = (material: MeshStandardMaterial, x: number, y: number, z: number,
      width: number, height: number, length: number) => {
      const mesh = new Mesh(this.box, material);
      mesh.position.set(x, y, z);
      mesh.scale.set(width, height, length);
      this.group.add(mesh);
    };
    for (const side of [-1, 1]) {
      part(this.black, side * 0.81, 0.05, 0, 0.22, 0.1, 0.78);
      part(this.white, side * 0.81, 0.56, 0, 0.09, 1.1, 0.08);
      const cone = new Mesh(this.cone, this.orange);
      cone.position.set(side * 1.06, 0.35, 0.2);
      this.group.add(cone);
      part(this.black, side * 1.06, 0.03, 0.2, 0.37, 0.06, 0.37);
    }
    for (const y of [0.57, 0.93]) {
      part(this.white, 0, y, 0, 2.12, 0.24, 0.1);
      for (let i = -4; i <= 4; i++)
        part(this.orange, i * 0.232, y, 0, 0.12, 0.235, 0.106);
    }
  }
  place([x, z]: XY, y: number, ground: number) {
    this.body.elevation = y;
    this.body.x = x;
    this.body.z = z;
    this.body.edge.deck = y - ground;
    this.group.position.set(x, y, z);
  }
  dispose() {
    this.group.removeFromParent();
    for (const item of [this.orange, this.white, this.black, this.box, this.cone]) item.dispose();
  }
}
