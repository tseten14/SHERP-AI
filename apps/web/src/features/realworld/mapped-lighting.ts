import { Group, PointLight, Vector3, MathUtils } from "three";
import { surfaceAt } from "./terrain";
import type { World } from "./world.worker";

type Fixture = { id: string; position: Vector3 };
const cell = 40;
const key = (x: number, z: number) =>
  Math.floor(x / cell) + "/" + Math.floor(z / cell);

/** Fixed pool of luminaires. Pole coordinates are sourced, optics and output are illustrative. */
export class MappedLighting {
  readonly group = new Group();
  private cells = new Map<string, Fixture[]>();
  private readonly slots = Array.from({ length: 4 }, () => ({
    light: new PointLight(0xffdaaf, 0, 22, 2),
    id: "",
    weight: 0,
  }));
  private last = 0;
  private candidates: Fixture[] = [];
  private selectionTime = 0;
  private selectionPosition = new Vector3(Infinity, 0, Infinity);

  constructor() {
    this.group.name = "Mapped night lighting";
    this.group.add(...this.slots.map((slot) => slot.light));
    this.group.visible = false;
  }

  setWorld(world: Pick<World, "objects" | "grid">) {
    this.cells.clear();
    for (const record of world.objects) {
      if (record.geometryType !== "Point" || record.category !== "street lamp")
        continue;
      const { x, z } = record;
      // Align the light to the same bracket as the fixture mesh.
      const p = new Vector3(x + 0.59, surfaceAt(world.grid, x, z) + 5.53, z);
      const id = key(p.x, p.z);
      if (!this.cells.has(id)) this.cells.set(id, []);
      this.cells.get(id)!.push({ id: record.id, position: p });
    }
    this.selectionTime = 0;
    this.candidates = [];
    for (const s of this.slots) {
      s.id = "";
      s.light.intensity = 0;
      s.weight = 0;
    }
  }

  update(
    eye: Vector3,
    hour: number,
    enabled: boolean,
    solar = Math.sin(((hour - 6) * Math.PI) / 12),
  ) {
    const darkness = 1 - MathUtils.smoothstep(solar, -0.12, 0.12);
    const now = performance.now() / 1000;
    const delta = Math.max(0, Math.min(0.25, now - this.last));
    this.last = now;
    this.group.visible = enabled && darkness > 0.01 && this.cells.size > 0;
    if (!this.group.visible) return;
    if (
      now - this.selectionTime > 0.25 ||
      eye.distanceToSquared(this.selectionPosition) > 36
    ) {
      const nearby: Fixture[] = [];
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const fixtures = this.cells.get(
            key(eye.x + cell * i, eye.z + cell * j),
          );
          if (fixtures)
            for (const f of fixtures)
              if (f.position.distanceToSquared(eye) < cell * cell)
                nearby.push(f);
        }
      this.candidates = nearby
        .sort(
          (a, b) =>
            a.position.distanceToSquared(eye) -
            b.position.distanceToSquared(eye),
        )
        .slice(0, this.slots.length);
      this.selectionPosition.copy(eye);
      this.selectionTime = now;
    }
    for (const slot of this.slots) {
      const wanted = this.candidates.find((f) => f.id === slot.id);
      if (!wanted && slot.weight < 0.015) {
        const free = this.candidates.find(
          (f) => !this.slots.some((s) => s.id === f.id),
        );
        slot.id = free?.id ?? "";
        if (free) slot.light.position.copy(free.position);
        slot.weight = 0;
      }
      const target = this.candidates.some((f) => f.id === slot.id) ? 1 : 0;
      slot.weight = MathUtils.damp(slot.weight, target, 8, delta);
      slot.light.intensity = darkness * slot.weight * 110;
    }
  }
  dispose() {
    this.cells.clear();
    this.candidates = [];
    this.group.removeFromParent();
    for (const s of this.slots) s.light.dispose();
  }
}
