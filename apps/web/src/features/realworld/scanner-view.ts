import * as THREE from "three";
import { beamCount, RangeScanner, scanRange } from "./range-scan";
import type { Collider } from "./geometry";

export class ScannerView {
  readonly group = new THREE.Group();
  private readonly coordinates = new Float32Array(beamCount * 3);
  private readonly points = new THREE.BufferGeometry();
  private readonly ring: THREE.LineLoop;
  private shapes: Collider[] = [];
  private scanner?: RangeScanner;
  private lastScan = -Infinity;
  constructor() {
    this.points.setAttribute(
      "position",
      new THREE.BufferAttribute(this.coordinates, 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    this.points.setDrawRange(0, 0);
    const cloud = new THREE.Points(
      this.points,
      new THREE.PointsMaterial({
        color: "#a0f2c2",
        size: 4,
        sizeAttenuation: false,
        depthWrite: false,
        // Offset in depth so a wall does not hide its coincident range return.
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    cloud.frustumCulled = false;
    const loop = new THREE.BufferGeometry().setFromPoints(
      Array.from({ length: 96 }, (_, i) => {
        const a = (i / 96) * Math.PI * 2;
        return new THREE.Vector3(
          scanRange * Math.cos(a),
          0,
          scanRange * Math.sin(a),
        );
      }),
    );
    this.ring = new THREE.LineLoop(
      loop,
      new THREE.LineBasicMaterial({
        color: "#8cdabb",
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    this.group.add(cloud, this.ring);
    this.group.visible = false;
  }
  setWorld(shapes: Collider[]) {
    this.shapes = shapes;
    this.scanner = undefined;
    this.lastScan = -Infinity;
    this.points.setDrawRange(0, 0);
  }
  draw(active: boolean, position: THREE.Vector3, height: number, now: number) {
    this.group.visible = active;
    if (!active) {
      this.lastScan = -Infinity;
      return;
    }
    if (now - this.lastScan < 200) return;
    this.lastScan = now;
    this.scanner ??= new RangeScanner(this.shapes);
    const { x, y, z } = position;
    this.ring.position.set(x, y + height, z);
    const count = this.scanner.scan(x, y + height, z, this.coordinates);
    this.points.setDrawRange(0, count);
    this.points.getAttribute("position").needsUpdate = true;
  }
}
