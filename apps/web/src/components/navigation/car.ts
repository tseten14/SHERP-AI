import * as THREE from "three";
import { MercatorCoordinate, type CustomLayerInterface } from "maplibre-gl";
import type { Coord } from "./routes";

import { perception } from "./perception";
export function vehicle() {
  const scene = new THREE.Scene(),
    camera = new THREE.Camera(),
    car = new THREE.Group();
  const materials: THREE.Material[] = [],
    geometries: THREE.BufferGeometry[] = [];
  function box(
    w: number,
    l: number,
    h: number,
    x: number,
    y: number,
    z: number,
    color: number,
  ) {
    const g = new THREE.BoxGeometry(w, l, h),
      m = new THREE.MeshStandardMaterial({ color });
    materials.push(m);
    geometries.push(g);
    const part = new THREE.Mesh(g, m);
    part.position.set(x, y, z);
    car.add(part);
  }
  box(1.95, 4.6, 0.8, 0, 0, 0.74, 0xef9936);
  box(1.62, 2.4, 0.72, 0, -0.15, 1.46, 0x264347);
  for (const x of [-0.97, 0.97])
    for (const y of [-1.43, 1.43]) box(0.32, 0.72, 0.67, x, y, 0.4, 0x18201c);
  for (const x of [-0.67, 0.67]) box(0.44, 0.12, 0.18, x, 2.3, 0.83, 0xffefaa);
  for (const x of [-0.67, 0.67]) box(0.42, 0.12, 0.17, x, -2.3, 0.82, 0xd64c37);
  box(1.2, 1.45, 0.14, 0, -0.15, 1.86, 0xdb8037);
  car.scale.setScalar(1.27);
  scene.add(car, new THREE.AmbientLight(0xffffff, 1.6));
  const sensors = perception();
  scene.add(sensors.group);
  const light = new THREE.DirectionalLight(0xffffff, 2.4);
  light.position.set(-4, 6, 10);
  scene.add(light);
  let pose: { at: Coord; bearing: number } | null = null,
    renderer: THREE.WebGLRenderer | undefined;
  const local = new THREE.Matrix4(),
    rotation = new THREE.Matrix4(),
    scale = new THREE.Vector3();
  const layer: CustomLayerInterface = {
    id: "navigation-car",
    type: "custom",
    renderingMode: "3d",
    onAdd(map, gl) {
      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl as WebGL2RenderingContext,
      });
      renderer.autoClear = false;
    },
    render(_, args) {
      if (!pose || !renderer) return;
      const p = MercatorCoordinate.fromLngLat(pose.at, 0.12),
        s = p.meterInMercatorCoordinateUnits();
      local
        .makeTranslation(p.x, p.y, p.z)
        .scale(scale.set(s, -s, s))
        .multiply(rotation.makeRotationZ((-pose.bearing * Math.PI) / 180));
      camera.projectionMatrix
        .fromArray(args.defaultProjectionData.mainMatrix)
        .multiply(local);
      renderer.resetState();
      renderer.render(scene, camera);
    },
    onRemove() {
      sensors.dispose();
      renderer?.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
  return {
    layer,
    sensors,
    set(at: Coord | null, bearing = 0, showBody = true) {
      const changed = at
        ? pose?.at[0] !== at[0] ||
          pose?.at[1] !== at[1] ||
          pose?.bearing !== bearing ||
          car.visible !== showBody
        : pose !== null;
      if (!changed) return false;
      car.visible = showBody;
      pose = at ? { at, bearing } : null;
      return true;
    },
  };
}
