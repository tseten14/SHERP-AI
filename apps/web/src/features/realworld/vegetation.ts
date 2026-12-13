import * as THREE from "three";
import { foliageSlices, foliageMaterial } from "./foliage-slices";
import { uploadInstances } from "./instance-upload";

/** A shared crown with overlapping foliage masses. Placement comes from the inventory.
 * Silhouette, orientation, colour and leaf density are illustrative.
 */
export function deciduousCrown() {
  const leaf = new THREE.IcosahedronGeometry(1, 0);
  const base = leaf.getAttribute("position");
  const coordinates: number[] = [],
    normals: number[] = [],
    shades: number[] = [];
  for (const [x, y, z, w, h] of [
    [-0.28, -0.06, 0.16, 0.75, 0.8],
    [0.26, -0.13, -0.16, 0.74, 0.71],
    [0.06, 0.29, 0.02, 0.68, 0.73],
  ]) {
    for (let i = 0; i < base.count; i++) {
      const vx = base.getX(i),
        vy = base.getY(i),
        vz = base.getZ(i);
      coordinates.push(x + vx * w, y + vy * h, z + vz * w);
      normals.push(vx, vy, vz);
      const occlusion = 0.71 + (vy + 1) * 0.13;
      shades.push(occlusion, occlusion, occlusion * 0.96);
    }
  }
  leaf.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(coordinates, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(shades, 3));
  return g;
}

type Tree = {
  x: number;
  y: number;
  z: number;
  size: number;
  yaw: number;
  tint: THREE.Color;
  near: boolean;
  // Static trunk position, yaw and surveyed dimensions survive camera motion.
  matrix?: THREE.Matrix4;
  leaf?: THREE.Color;
};
type Cell = { bounds: THREE.Box3; trees: Tree[] };
type Block = { bounds: THREE.Box3; cells: Cell[] };

function distantTree() {
  const crown = new THREE.OctahedronGeometry(1);
  const p = Array.from(crown.getAttribute("position").array),
    n = Array.from(crown.getAttribute("normal").array);
  const color = Array.from({ length: p.length }, () => 1);
  crown.dispose();
  // A triangular trunk shares the crown draw call at distance.
  for (let i = 0; i < 3; i++) {
    const a = (2 * Math.PI * i) / 3,
      b = (2 * Math.PI * (i + 1)) / 3;
    p.push(
      0,
      -0.45,
      0,
      0.09 * Math.cos(a),
      -1.86,
      0.09 * Math.sin(a),
      0.09 * Math.cos(b),
      -1.86,
      0.09 * Math.sin(b),
    );
    for (let j = 0; j < 3; j++) {
      n.push(Math.cos(a), 0, Math.sin(a));
      color.push(0.68, 0.46, 0.36);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  return g;
}

export class TreeLayer extends THREE.Group {
  private readonly original: [
    THREE.BufferGeometry,
    THREE.BufferGeometry,
    THREE.Material,
  ];
  private detailedLeaves?: [
    THREE.BufferGeometry,
    THREE.BufferGeometry,
    THREE.Material,
    THREE.Material,
  ];
  private reality = false;
  private texturedDistance = false;
  private surveyShape?: (
    x: number,
    z: number,
  ) => { height: number; diameter: number } | undefined;
  private readonly wind = { value: 0 };
  private readonly blocks: Block[] = [];
  readonly nearCanopies: THREE.InstancedMesh;
  readonly farCanopies: THREE.InstancedMesh;
  readonly trunks: THREE.InstancedMesh;
  private readonly transform = new THREE.Object3D();
  private readonly lastPosition = new THREE.Vector3(
    Infinity,
    Infinity,
    Infinity,
  );
  private readonly lastRotation = new THREE.Quaternion();
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private lastProjection = "";
  private lastUpdate = -Infinity;
  constructor(
    mapped: [number, number, number][],
    floor: (x: number, z: number) => number,
    geographic?: (x: number, z: number) => [number, number],
  ) {
    super();
    this.name = "trees";
    const foliage = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.nearCanopies = new THREE.InstancedMesh(
      deciduousCrown(),
      foliage,
      mapped.length,
    );
    this.farCanopies = new THREE.InstancedMesh(
      distantTree(),
      foliage,
      mapped.length,
    );
    this.original = [
      this.nearCanopies.geometry,
      this.farCanopies.geometry,
      foliage,
    ];
    this.trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.11, 0.18, 1, 5),
      new THREE.MeshLambertMaterial({ color: "#776b54" }),
      mapped.length,
    );
    for (const mesh of [this.nearCanopies, this.farCanopies, this.trunks]) {
      mesh.name = "trees";
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.add(mesh);
    }
    this.nearCanopies.castShadow = true;
    const cells = new Map<string, Cell>();
    for (let i = 0; i < mapped.length; i++) {
      const [x, z, size] = mapped[i],
        y = floor(x, z);
      const at = geographic?.(x, z) ?? [x, z];
      const seed =
        (Math.imul(Math.round(at[0] * 100000), 1597334677) ^
          Math.imul(Math.round(at[1] * 100000), 3812015801)) >>>
        0;
      const key = Math.floor(x / 48) + "/" + Math.floor(z / 48);
      let cell = cells.get(key);
      if (!cell) {
        cell = { bounds: new THREE.Box3(), trees: [] };
        cells.set(key, cell);
      }
      cell.bounds.expandByPoint(
        new THREE.Vector3(x - size * 0.8, y, z - size * 0.8),
      );
      cell.bounds.expandByPoint(
        new THREE.Vector3(x + size * 0.8, y + size * 1.1, z + size * 0.8),
      );
      cell.trees.push({
        x,
        y,
        z,
        size,
        yaw: (seed / 4294967296) * Math.PI * 2,
        near: false,
        tint: new THREE.Color().setHSL(
          0.26 + (seed % 5) * 0.014,
          0.34,
          0.24 + (seed % 6) * 0.025,
        ),
      });
    }
    // Reject whole neighborhoods before testing individual 48 m cells.
    const blocks = new Map<string, Block>();
    for (const cell of cells.values()) {
      const { x, z } = cell.trees[0];
      const key = Math.floor(x / 384) + "/" + Math.floor(z / 384);
      let block = blocks.get(key);
      if (!block) {
        block = { bounds: new THREE.Box3(), cells: [] };
        blocks.set(key, block);
        this.blocks.push(block);
      }
      block.bounds.union(cell.bounds);
      block.cells.push(cell);
    }
  }
  configure(
    texture: THREE.Texture | null,
    surveyShape?: (
      x: number,
      z: number,
    ) => { height: number; diameter: number } | undefined,
    texturedDistance = true,
  ) {
    if (texture && !this.detailedLeaves)
      this.detailedLeaves = [
        foliageSlices(true),
        foliageSlices(false),
        foliageMaterial(texture, this.wind),
        foliageMaterial(texture, this.wind, true),
      ];
    this.reality = !!texture;
    this.texturedDistance = this.reality && texturedDistance;
    if (surveyShape !== this.surveyShape) {
      for (const block of this.blocks)
        for (const cell of block.cells)
          for (const tree of cell.trees) tree.matrix = undefined;
    }
    this.surveyShape = surveyShape;
    const assets =
      this.reality && this.detailedLeaves ? this.detailedLeaves : this.original;
    this.nearCanopies.geometry = assets[0];
    this.nearCanopies.material = assets[2];
    this.farCanopies.geometry = this.texturedDistance
      ? assets[1]
      : this.original[1];
    this.farCanopies.material = this.texturedDistance
      ? assets[2]
      : this.original[2];
    Object.assign(this.nearCanopies, {
      customDepthMaterial: this.reality ? this.detailedLeaves?.[3] : undefined,
    });
    this.lastUpdate = -Infinity;
    this.lastProjection = "";
  }
  animate(seconds: number) {
    this.wind.value = seconds;
  }
  update(
    camera: THREE.PerspectiveCamera,
    near: number,
    far: number,
    now: number,
  ) {
    // Chase-camera FOV changes continuously. It must not bypass the upload
    // budget and repack every visible tree on every drawn frame.
    if (!this.visible || now - this.lastUpdate < 90) return;
    const projectionKey = [
      camera.aspect,
      camera.fov,
      camera.far,
      near,
      far,
    ].join("/");
    const settingsChanged = projectionKey !== this.lastProjection;
    if (
      !settingsChanged &&
      this.lastPosition.distanceToSquared(camera.position) < 1 &&
      Math.abs(this.lastRotation.dot(camera.quaternion)) > 0.99996
    )
      return;
    this.lastPosition.copy(camera.position);
    this.lastRotation.copy(camera.quaternion);
    this.lastProjection = projectionKey;
    this.lastUpdate = now;
    camera.updateMatrixWorld();
    this.projection.copy(camera.projectionMatrix);
    // Keep cells just outside the viewport ready during a camera pan.
    this.projection.elements[0] *= 0.9;
    this.projection.elements[5] *= 0.9;
    this.projection.multiply(camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection);
    let trunks = 0,
      close = 0,
      distant = 0;
    const limit = far * far,
      detail = near * near,
      retainedDetail = (near + 5) ** 2;
    for (const block of this.blocks) {
      if (
        !this.frustum.intersectsBox(block.bounds) ||
        block.bounds.distanceToPoint(camera.position) > far
      )
        continue;
      for (const cell of block.cells) {
        if (
          !this.frustum.intersectsBox(cell.bounds) ||
          cell.bounds.distanceToPoint(camera.position) > far
        )
          continue;
        for (const tree of cell.trees) {
          const { x, y, z, size, yaw, tint } = tree;
          const d =
            (x - camera.position.x) ** 2 +
            (z - camera.position.z) ** 2 +
            (y + size * 0.7 - camera.position.y) ** 2;
          if (d > limit) continue;
          const detailed =
            d < (tree.near && near > 0 ? retainedDetail : detail);
          tree.near = detailed;
          const textured = this.reality && (detailed || this.texturedDistance);
          const mesh = detailed ? this.nearCanopies : this.farCanopies;
          const ix = detailed ? close++ : distant++;
          if (textured && tree.matrix && tree.leaf) {
            mesh.setMatrixAt(ix, tree.matrix);
            mesh.setColorAt(ix, tree.leaf);
            continue;
          }
          const t = this.transform;
          t.rotation.y = yaw;
          if (detailed && !textured) {
            t.position.set(x, y + size * 0.27, z);
            t.scale.set(size * 0.2, size * 0.58, size * 0.2);
            t.updateMatrix();
            this.trunks.setMatrixAt(trunks++, t.matrix);
          }

          t.position.set(x, y + size * 0.69, z);
          t.scale.set(size * 0.24, size * 0.37, size * 0.25);
          if (textured) {
            const surveyed = this.surveyShape?.(x, z);
            const height = surveyed?.height ?? size;
            const width = surveyed?.diameter
              ? surveyed.diameter / 0.6
              : size * 1.17;
            t.position.y = y + height * 0.5;
            t.scale.set(
              width,
              height / 0.94,
              surveyed ? surveyed.diameter / 0.885 : width,
            );
          }
          t.updateMatrix();
          mesh.setMatrixAt(ix, t.matrix);
          if (textured) {
            // Photographed albedo is already dark foliage. A small per-tree tint
            // preserves the variation without multiplying by the proxy's leaf colour.
            tree.matrix = t.matrix.clone();
            tree.leaf = new THREE.Color(
              1.03 + tint.r * 1.9,
              1.14 + tint.g * 1.65,
              0.94 + tint.b * 1.4,
            );
            mesh.setColorAt(ix, tree.leaf);
          } else mesh.setColorAt(ix, tint);
        }
      }
    }
    this.nearCanopies.count = close;
    this.trunks.count = trunks;
    this.farCanopies.count = distant;
    for (const mesh of [this.nearCanopies, this.farCanopies, this.trunks]) {
      uploadInstances(mesh);
      // Raycasting uses the current packed instance set.
      Object.assign(mesh, { boundingSphere: null });
    }
  }
  dispose() {
    for (const mesh of [this.nearCanopies, this.farCanopies, this.trunks]) {
      mesh.dispose();
    }
    for (const resource of this.original) resource.dispose();
    for (const resource of this.detailedLeaves ?? []) resource.dispose();
    this.trunks.geometry.dispose();
    (this.trunks.material as THREE.Material).dispose();
  }
}
