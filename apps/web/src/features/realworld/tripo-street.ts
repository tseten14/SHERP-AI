import {
  Box3,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  Texture,
  type Material,
} from "three";
import {
  loadTripo,
  tripoAsset,
  type TripoPlacement,
  type TripoSlot,
} from "./tripo-assets";

type Cell = {
  placements: TripoPlacement[];
  x: number;
  z: number;
  fallback: { visible: boolean }[];
  detail?: Group;
  visible: boolean;
};
type Layers = Record<TripoPlacement["layer"], boolean>;
type Template = { scene: Group; size: Vector3; anchor: Matrix4 };

function prepareAsset(scene: Group, slot: TripoSlot): Template | undefined {
  const bounds = new Box3().setFromObject(scene);
  const size = bounds.getSize(new Vector3());
  if (![size.x, size.y, size.z].every((v) => Number.isFinite(v) && v > 0.0001))
    return;
  const center = bounds.getCenter(new Vector3());
  // Long lamp arms should not move the mapped position of a pole's base.
  if (slot !== "building") {
    const base = new Box3(),
      point = new Vector3();
    const limit = bounds.min.y + size.y * 0.04;
    scene.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const positions = node.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        point
          .set(positions.getX(i), positions.getY(i), positions.getZ(i))
          .applyMatrix4(node.matrixWorld);
        if (point.y <= limit) base.expandByPoint(point);
      }
    });
    if (!base.isEmpty()) base.getCenter(center);
  }
  const anchor = new Matrix4().makeTranslation(
    -center.x,
    -bounds.min.y,
    -center.z,
  );
  return { scene, size, anchor };
}

function disposeAsset(scene: Group) {
  const textures = new Set<Texture>();
  const materials = new Set<Material>();
  const meshes = new Set<Mesh["geometry"]>();
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    meshes.add(node.geometry);
    for (const material of Array.isArray(node.material)
      ? node.material
      : [node.material])
      materials.add(material);
  });
  for (const geometry of meshes) geometry.dispose();
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value instanceof Texture) textures.add(value);
    }
    material.dispose();
  }
  for (const texture of textures) {
    texture.dispose();
    texture.image?.close?.();
  }
}

export class TripoStreet {
  private readonly group = new Group();
  private readonly loaded = new Map<TripoSlot, Template>();
  private readonly requested = new Map<TripoSlot, Promise<void>>();
  private readonly cells = new Map<string, Cell>();
  private readonly ordered: Cell[] = [];
  private invalidated = false;
  private closed = false;
  visibleInstances = 0;
  private lastX = Infinity;
  private lastZ = Infinity;
  private economical?: boolean;
  private retained = false;
  private uploaded = false;

  setWindow(parent: Group, placements: Record<string, TripoPlacement[]>) {
    this.clearWindow();
    for (const [key, list] of Object.entries(placements)) {
      const first = list[0];
      if (!first) continue;
      const cell: Cell = {
        placements: list,
        x: first.x,
        z: first.z,
        fallback: [],
        visible: false,
      };
      this.cells.set(key, cell);
      this.ordered.push(cell);
    }
    if (!this.ordered.length) return;
    parent.add(this.group);
    this.invalidated = true;
  }

  registerFallback(key: string, mesh: { visible: boolean }) {
    const cell = this.cells.get(key);
    if (!cell) return;
    cell.fallback.push(mesh);
    if (cell.visible) mesh.visible = false;
  }

  invalidate() {
    this.invalidated = true;
  }

  update(x: number, z: number, economical: boolean, layers: Layers) {
    if (!this.ordered.length) return;
    if (
      !this.invalidated &&
      economical === this.economical &&
      Math.hypot(x - this.lastX, z - this.lastZ) < 12
    )
      return;
    this.economical = economical;
    this.lastX = x;
    this.lastZ = z;
    const refreshLayers = this.invalidated;
    this.invalidated = false;
    const distance = (cell: Cell) => (x - cell.x) ** 2 + (z - cell.z) ** 2;
    // Only nearby cells can win a place in the detailed model budget.
    // Include the previous winners so their fallback can be restored.
    const radius = economical ? 56 : 105;
    const nearby = this.ordered.filter((cell) => {
      if (cell.visible || distance(cell) < radius * radius) return true;
      if (refreshLayers)
        for (const mesh of cell.fallback) mesh.visible = layers[cell.placements[0].layer];
      return false;
    });
    nearby.sort((a, b) => distance(a) - distance(b));
    let trianglesLeft = economical ? 9000 : 24000;
    let callsLeft = economical ? 5 : 12;
    let built = false;
    this.visibleInstances = 0;
    for (const cell of nearby) {
      const { slot, layer } = cell.placements[0];
      const asset = tripoAsset(slot);
      if (!asset) continue;
      const inLayer = layers[layer];
      const cost = asset.triangles * cell.placements.length;
      const eligible =
        inLayer &&
        distance(cell) < (radius + (cell.visible ? 12 : 0)) ** 2 &&
        cost <= trianglesLeft &&
        asset.primitives <= callsLeft;
      if (eligible && !cell.detail) {
        const template = this.loaded.get(slot);
        if (!template) this.request(slot);
        else if (built) this.invalidated = true;
        else {
          cell.detail = this.createBatch(template, cell.placements);
          built = true;
        }
      }
      const visible = eligible && !!cell.detail;
      if (visible) {
        trianglesLeft -= cost;
        callsLeft -= asset.primitives;
        this.visibleInstances += cell.placements.length;
      } else if (cell.detail && !this.retained) {
        this.releaseBatch(cell.detail);
        cell.detail = undefined;
      }
      cell.visible = visible;
      if (cell.detail) {
        cell.detail.visible = visible;
        if (this.uploaded) {
          if (visible && !cell.detail.parent) this.group.add(cell.detail);
          if (!visible) cell.detail.removeFromParent();
        }
      }
      for (const mesh of cell.fallback) mesh.visible = inLayer && !visible;
    }
  }

  async preload() {
    const parent = this.group.parent;
    const slots = new Set(this.ordered.map((cell) => cell.placements[0].slot));
    this.retained = true;
    await Promise.all([...slots].filter(tripoAsset).map((slot) => this.request(slot)));
    if (this.closed || this.group.parent !== parent) return;
    for (const cell of this.ordered) {
      const asset = this.loaded.get(cell.placements[0].slot);
      if (!asset || cell.detail) continue;
      cell.detail = this.createBatch(asset, cell.placements);
      cell.detail.visible = false;
    }
    this.invalidate();
  }

  // Keep the uploaded buffers and instances for instant reuse. Only neighborhood
  // models need to participate in the scene graph's per-frame matrix traversal.
  finishUpload() {
    this.uploaded = true;
    for (const cell of this.ordered) {
      if (!cell.visible) cell.detail?.removeFromParent();
    }
  }

  private request(slot: TripoSlot) {
    const prior = this.requested.get(slot);
    if (prior) return prior;
    const pending = loadTripo(slot).then(
      ({ scene }) => {
        const template = this.closed ? undefined : prepareAsset(scene, slot);
        if (!template) {
          disposeAsset(scene);
          return;
        }
        this.loaded.set(slot, template);
        this.invalidate();
      },
      () => {},
    );
    this.requested.set(slot, pending);
    return pending;
  }

  private createBatch(
    { scene, size, anchor }: Template,
    placements: TripoPlacement[],
  ) {
    const group = new Group();
    group.matrixAutoUpdate = false;
    const transform = new Matrix4();
    const tiltMatrix = new Matrix4();
    const tilt = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const surface = new Vector3();
    const scale = new Vector3();
    const layer = placements[0].layer;
    scene.traverse((node) => {
      if (!(node instanceof Mesh) || Array.isArray(node.material)) return;
      const mesh = new InstancedMesh(
        node.geometry,
        node.material,
        placements.length,
      );
      mesh.name = layer === "buildings" ? "walls" : layer;
      mesh.matrixAutoUpdate = false;
      for (const [index, place] of placements.entries()) {
        const [width, height, depth] = place.dimensions;
        scale.set(width / size.x, height / size.y, depth / size.z);
        transform.makeRotationY(place.yaw).scale(scale);
        if (place.up) {
          tilt.setFromUnitVectors(up, surface.fromArray(place.up).normalize());
          transform.premultiply(tiltMatrix.makeRotationFromQuaternion(tilt));
        }
        transform.setPosition(place.x, place.y, place.z);
        mesh.setMatrixAt(
          index,
          transform.multiply(anchor).multiply(node.matrixWorld),
        );
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    });
    this.group.add(group);
    return group;
  }

  private releaseBatch(group: Group) {
    group.traverse((node) => {
      if (node instanceof InstancedMesh) node.dispose();
    });
    group.removeFromParent();
  }

  clearWindow() {
    this.retained = false;
    this.uploaded = false;
    for (const cell of this.ordered) {
      if (cell.visible) for (const mesh of cell.fallback) mesh.visible = true;
      if (cell.detail) this.releaseBatch(cell.detail);
    }
    this.group.clear();
    this.group.removeFromParent();
    this.cells.clear();
    this.ordered.length = 0;
    this.visibleInstances = 0;
    this.lastX = this.lastZ = Infinity;
  }

  close() {
    this.closed = true;
    this.clearWindow();
    for (const asset of this.loaded.values()) disposeAsset(asset.scene);
    this.loaded.clear();
  }
}
