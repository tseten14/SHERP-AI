import * as THREE from "three";
import { sample, type Journey, type Coord } from "./routes";
export type Layers = { objects: boolean; points: boolean; coverage: boolean };
export const initialLayers: Layers = {
  objects: true,
  points: true,
  coverage: true,
};
const specs = [
  { name: "Lead vehicle", side: 0, ahead: 22, ratio: 0.96 },
  { name: "Pedestrian", side: 7, ahead: 38, ratio: 0.12 },
  { name: "Road cone", side: -3, ahead: 16, ratio: 0 },
];
export function actors(route: Journey, progress: number) {
  const ego = sample(route, progress),
    length = route.offsets.at(-1)!,
    speed = length / route.seconds;
  // Repeat the scenario in 100 m blocks; only show objects inside the sensor radius.
  return specs.flatMap((s) => {
    const block = Math.floor((ego.d * (1 - s.ratio) - s.ahead) / 100);
    return [block - 1, block, block + 1]
      .filter((n) => n >= 0)
      .flatMap((n) => {
        const d = n * 100 + s.ahead + ego.d * s.ratio;
        if (d < 0 || d > length) return [];
        const target = sample(route, d / length),
          a = (target.bearing * Math.PI) / 180;
        const lat = target.at[1] - (Math.sin(a) * s.side) / 111320;
        const lon =
          target.at[0] +
          (Math.cos(a) * s.side) / (111320 * Math.cos((lat * Math.PI) / 180));
        const east =
            (lon - ego.at[0]) * 111320 * Math.cos((lat * Math.PI) / 180),
          north = (lat - ego.at[1]) * 111320;
        const bearing = (Math.atan2(east, north) * 180) / Math.PI,
          range = Math.hypot(east, north);
        if (range > 48) return [];
        const angle = ((bearing - ego.bearing) * Math.PI) / 180;
        return [
          {
            name: s.name,
            at: [lon, lat] as Coord,
            range,
            bearing: (bearing + 360) % 360,
            speed: s.ratio * speed,
            x: range * Math.sin(angle),
            y: range * Math.cos(angle),
            angle: ((ego.bearing - target.bearing) * Math.PI) / 180,
          },
        ];
      });
  });
}
export function perception() {
  const group = new THREE.Group();
  const coverage = new THREE.Mesh(
    new THREE.RingGeometry(47.65, 48, 80),
    new THREE.MeshBasicMaterial({ color: 0x00877a, side: THREE.DoubleSide }),
  );
  coverage.position.z = 0.18;
  group.add(coverage);
  const shapes = {
    vehicle: new THREE.BoxGeometry(1, 1, 1),
    pedestrian: new THREE.SphereGeometry(0.5, 12, 10),
    cone: new THREE.ConeGeometry(0.5, 1, 12).rotateX(Math.PI / 2),
  };
  const slots = Array.from({ length: 9 }, () => {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>(
      shapes.vehicle,
      new THREE.MeshBasicMaterial({ color: 0x167586 }),
    );
    const cloud = new Float32Array(96 * 3);
    for (let i = 0; i < 96; i++) {
      const theta = (i * Math.PI) / 12;
      cloud[i * 3] = 0.54 * Math.cos(theta);
      cloud[i * 3 + 1] = 0.54 * Math.sin(theta);
      cloud[i * 3 + 2] = (Math.floor(i / 24) / 3 - 0.5) * 1.1;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(cloud, 3));
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color: 0xf5e752,
        size: 2,
        sizeAttenuation: false,
      }),
    );
    group.add(mesh, points);
    return { group, mesh, points };
  });
  slots.forEach((s) => group.add(s.group));
  group.visible = false;
  return {
    group,
    update(items: ReturnType<typeof actors>, layers: Layers) {
      group.visible = true;
      coverage.visible = layers.coverage;
      slots.forEach((s, i) => {
        const obj = items[i];
        s.group.visible = !!obj;
        if (!obj) return;
        const size =
          obj.name === "Lead vehicle"
            ? [1.9, 4.2, 1.5]
            : obj.name === "Pedestrian"
              ? [0.55, 0.6, 1.7]
              : [0.45, 0.45, 0.8];
        s.group.scale.set(size[0], size[1], size[2]);
        s.group.position.set(obj.x, obj.y, size[2] / 2);
        s.group.rotation.z = obj.angle;
        s.mesh.geometry =
          obj.name === "Lead vehicle"
            ? shapes.vehicle
            : obj.name === "Pedestrian"
              ? shapes.pedestrian
              : shapes.cone;
        s.mesh.visible = layers.objects;
        s.points.visible = layers.points;
        s.mesh.material.color.setHex(
          obj.name === "Road cone"
            ? 0xe26e24
            : obj.name === "Pedestrian"
              ? 0xad477c
              : 0x167586,
        );
      });
    },
    dispose() {
      coverage.geometry.dispose();
      coverage.material.dispose();
      Object.values(shapes).forEach((shape) => shape.dispose());
      for (const s of slots) {
        s.mesh.material.dispose();
        s.points.geometry.dispose();
        s.points.material.dispose();
      }
    },
  };
}
