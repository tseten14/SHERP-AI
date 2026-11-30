// Rebuild the original survey aircraft with: node apps/web/scripts/build-survey-drone.mjs
import { writeFile } from "node:fs/promises";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import {
  mergeGeometries,
  mergeVertices,
} from "three/examples/jsm/utils/BufferGeometryUtils.js";

const model = new THREE.Group();
model.name = "Survey quadcopter";
model.userData = {
  representation: "original synthetic aircraft",
  units: "meters",
};
const materials = {
  shell: new THREE.MeshStandardMaterial({
    color: "#d1d0bd",
    roughness: 0.42,
    metalness: 0.18,
  }),
  motors: new THREE.MeshStandardMaterial({
    color: "#555b59",
    roughness: 0.34,
    metalness: 0.75,
  }),
  carbon: new THREE.MeshStandardMaterial({ color: "#202a2d", roughness: 0.49 }),
  lens: new THREE.MeshStandardMaterial({
    color: "#354f58",
    roughness: 0.12,
    metalness: 0.38,
  }),
  beacon: new THREE.MeshStandardMaterial({
    color: "#db8a35",
    emissive: "#d17735",
    emissiveIntensity: 0.68,
  }),
};
const groups = new Map();
function add(
  material,
  geometry,
  position,
  rotation = [0, 0, 0],
  scale = [1, 1, 1],
) {
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...scale),
  );
  const key = groups.get(material) ?? [];
  key.push(geometry.toNonIndexed().applyMatrix4(matrix));
  groups.set(material, key);
}
const body = new THREE.SphereGeometry(1, 12, 8);
const tube = new THREE.CylinderGeometry(1, 1, 1, 10);
const cube = new THREE.BoxGeometry(1, 1, 1);
function strut(start, end, radius, material) {
  const a = new THREE.Vector3(...start),
    b = new THREE.Vector3(...end);
  const direction = b.clone().sub(a);
  const length = direction.length();
  const rotation = new THREE.Euler().setFromQuaternion(
    new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      direction.normalize(),
    ),
  );
  add(
    material,
    tube,
    a.lerp(b, 0.5).toArray(),
    [rotation.x, rotation.y, rotation.z],
    [radius, length, radius],
  );
}
add("shell", body, [0, 0.025, 0], [0, 0, 0], [0.15, 0.08, 0.22]);
add("carbon", cube, [0, -0.035, 0.035], [0, 0, 0], [0.19, 0.09, 0.27]);
add("motors", cube, [0, 0.075, 0.045], [0, 0, 0], [0.14, 0.04, 0.2]);
for (let i = -2; i <= 2; i++)
  add(
    "carbon",
    cube,
    [i * 0.021, 0.098, 0.055],
    [0, 0, 0],
    [0.009, 0.004, 0.105],
  );
for (const side of [-1, 1]) {
  strut(
    [side * 0.09, -0.055, -0.1],
    [side * 0.155, -0.16, -0.12],
    0.011,
    "motors",
  );
  strut(
    [side * 0.09, -0.055, 0.1],
    [side * 0.155, -0.16, 0.12],
    0.011,
    "motors",
  );
  strut(
    [side * 0.155, -0.16, -0.16],
    [side * 0.155, -0.16, 0.16],
    0.012,
    "carbon",
  );
  for (const end of [-1, 1]) {
    strut(
      [side * 0.085, 0, end * 0.07],
      [side * 0.23, 0.035, end * 0.23],
      0.026,
      "carbon",
    );
    add(
      "motors",
      tube,
      [side * 0.23, 0.056, end * 0.23],
      [0, 0, 0],
      [0.041, 0.079, 0.041],
    );
    add(
      "shell",
      tube,
      [side * 0.23, 0.09, end * 0.23],
      [0, 0, 0],
      [0.045, 0.016, 0.045],
    );
    add(
      "beacon",
      cube,
      [side * 0.24, 0.015, end * 0.236],
      [0, 0, 0],
      [0.031, 0.014, 0.031],
    );
  }
}
add("shell", body, [0, -0.09, -0.14], [0, 0, 0], [0.062, 0.057, 0.057]);
add(
  "carbon",
  tube,
  [0, -0.09, -0.19],
  [Math.PI * 0.5, 0, 0],
  [0.038, 0.05, 0.038],
);
add(
  "lens",
  tube,
  [0, -0.09, -0.218],
  [Math.PI * 0.5, 0, 0],
  [0.032, 0.009, 0.032],
);
for (const [name, parts] of groups) {
  const geometry = mergeGeometries(parts);
  geometry.deleteAttribute("uv");
  const mesh = new THREE.Mesh(mergeVertices(geometry), materials[name]);
  mesh.name = name;
  model.add(mesh);
}
globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((result) => {
      this.result = result;
      this.onloadend?.();
    });
  }
};
const bytes = await new GLTFExporter().parseAsync(model, { binary: true });
await writeFile(
  new URL("../public/realworld/survey-drone.glb", import.meta.url),
  Buffer.from(bytes),
);
