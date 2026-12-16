import * as THREE from "three";
import { MercatorCoordinate, type CustomLayerInterface } from "maplibre-gl";
import type { SensorObject } from "./city-objects";
import { places } from "./routes";

import { campusRelief, standardHeight } from "./explore-landmarks";

function updateInstances(attribute: THREE.InstancedBufferAttribute, count: number) {
  if (!count) return;
  // Three r187 supports update ranges. The project's shared types predate them.
  const buffer = attribute as typeof attribute & {
    clearUpdateRanges(): void;
    addUpdateRange(start: number, count: number): void;
  };
  buffer.clearUpdateRanges();
  buffer.addUpdateRange(0, count * attribute.itemSize);
  buffer.needsUpdate = true;
}

export function cityModels(dark: boolean, buildings: boolean) {
  const scene = new THREE.Scene();
  const relief = buildings ? campusRelief(dark) : null;
  if (relief) scene.add(relief.mesh);
  const camera = new THREE.Camera();
  const origin = MercatorCoordinate.fromLngLat(places[0].at);
  const m = origin.meterInMercatorCoordinateUnits();
  const transform = new THREE.Matrix4()
    .makeTranslation(origin.x, origin.y, 0)
    .scale(new THREE.Vector3(m, -m, m));
  const orientation = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const size = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const limit = 3000;
  function instances(geometry: THREE.BufferGeometry, color: number) {
    const mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshLambertMaterial({ color }),
      limit,
    );
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }
  const trunk = instances(
    new THREE.CylinderGeometry(0.1, 0.15, 1, 6).rotateX(Math.PI / 2),
    0x7c573e,
  );
  const canopy = instances(new THREE.IcosahedronGeometry(1, 1), 0xffffff);
  const conifer = instances(
    new THREE.ConeGeometry(1, 2, 6).rotateX(Math.PI / 2),
    0x388060,
  );
  const pole = instances(
    new THREE.CylinderGeometry(0.07, 0.09, 1, 5).rotateX(Math.PI / 2),
    0x617775,
  );
  const sign = instances(
    new THREE.CylinderGeometry(0.37, 0.37, 0.08, 8),
    0xac4035,
  );
  const signal = instances(new THREE.BoxGeometry(0.28, 0.34, 0.61), 0x273e44);
  const lamp = instances(new THREE.BoxGeometry(0.2, 0.63, 0.14), 0xffdf8a);
  const bench = instances(new THREE.BoxGeometry(1.4, 0.52, 0.5), 0x896647);
  const meshes = [trunk, canopy, conifer, pole, sign, signal, lamp, bench];
  const sun = new THREE.DirectionalLight(0xfff9ec, dark ? 1.2 : 2.05);
  sun.position.set(-10, 3, 12);
  scene.add(new THREE.AmbientLight(0xf0f6ff, dark ? 1.35 : 1.95), sun);
  let renderer: THREE.WebGLRenderer | undefined;
  const layer: CustomLayerInterface = {
    id: "city-meshes",
    type: "custom",
    renderingMode: "3d",
    onAdd(map, gl) {
      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl as WebGL2RenderingContext,
      });
      renderer.autoClear = false;
      if (relief)
        map.setPaintProperty(
          "city-buildings",
          "fill-extrusion-height",
          relief.height,
        );
    },
    render(_, args) {
      if (!renderer || (!relief && !meshes.some((mesh) => mesh.count))) return;
      camera.projectionMatrix
        .fromArray(args.defaultProjectionData.mainMatrix)
        .multiply(transform);
      renderer.resetState();
      renderer.render(scene, camera);
    },
    onRemove(map) {
      if (relief) {
        relief.mesh.geometry.dispose();
        relief.mesh.material.dispose();
        if (map.getLayer("city-buildings"))
          map.setPaintProperty(
            "city-buildings",
            "fill-extrusion-height",
            standardHeight,
          );
      }
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
      renderer?.dispose();
      renderer = undefined;
    },
  };
  const foliage = (
    dark
      ? [0x287254, 0x388368, 0x49906b, 0x39785a]
      : [0x6abb72, 0x8bce79, 0x56ad74, 0x78c681]
  ).map((c) => new THREE.Color(c));
  function set(objects: SensorObject[]) {
    for (const mesh of meshes) mesh.count = 0;
    for (const o of objects) {
      const p = MercatorCoordinate.fromLngLat(o.at);
      const x = (p.x - origin.x) / m,
        y = (origin.y - p.y) / m;
      const place = (
        mesh: THREE.InstancedMesh,
        z: number,
        sx = 1,
        sy = 1,
        sz = 1,
      ) => {
        if (mesh.count === limit) return;
        matrix.compose(
          position.set(x, y, z),
          orientation,
          size.set(sx, sy, sz),
        );
        mesh.setMatrixAt(mesh.count++, matrix);
      };
      if (o.subclass === "tree") {
        const variant = Math.abs(Math.floor(x * 3 + y * 7)) % foliage.length;
        let height = 7 + variant,
          trunkScale = 1,
          narrow = false,
          spread: number | undefined;
        try {
          const attributes = JSON.parse(o.tags ?? "{}");
          narrow =
            /pinus|picea|abies|thuja|tsuga|juniper|spruce|pine|fir|cedar/i.test(
              [attributes.species, attributes.genus, o.name]
                .filter(Boolean)
                .join(" "),
            );
          const diameter = Number(attributes["diameter:crown"]);
          if (diameter > 0) spread = Math.min(12, diameter / 2);
          const mappedHeight = Number(attributes.height);
          if (mappedHeight > 0) height = Math.min(25, mappedHeight);
          if (o.source === "ann_arbor_trees" && Number(attributes.diameter) > 0)
            trunkScale = Math.max(
              0.65,
              Math.min(4, (Number(attributes.diameter) * 0.0254) / 0.25),
            );
          const range = attributes.height_ft
            ?.match(/\d+(?:\.\d+)?/g)
            ?.map(Number);
          if (range?.length)
            height = Math.min(
              25,
              Math.max(2, (range[0] + (range[1] ?? range[0])) * 0.1524),
            );
        } catch {}
        if (!narrow && canopy.count < limit)
          canopy.setColorAt(canopy.count, foliage[variant]);
        place(trunk, height * 0.27, trunkScale, trunkScale, height * 0.54);
        place(
          narrow ? conifer : canopy,
          height * (narrow ? 0.6 : 0.68),
          spread ?? height * (narrow ? 0.18 : 0.36),
          spread ?? height * (narrow ? 0.18 : 0.33),
          height * (narrow ? 0.4 : 0.37),
        );
      } else if (
        o.subclass === "stop" ||
        o.subclass === "traffic_signals" ||
        o.subclass === "street_lamp"
      ) {
        const height =
          o.subclass === "street_lamp"
            ? 7
            : o.subclass === "traffic_signals"
              ? 4.6
              : 2.2;
        place(pole, height * 0.5, 1, 1, height);
        place(
          o.subclass === "street_lamp"
            ? lamp
            : o.subclass === "traffic_signals"
              ? signal
              : sign,
          height,
        );
      } else if (o.subclass === "bus_stop" || o.subclass === "bench")
        place(bench, 0.45);
    }
    // The renderer draws only the populated prefix. Update those entries
    // instead of uploading every mesh's reserved buffer on each refresh.
    if (canopy.instanceColor) updateInstances(canopy.instanceColor, canopy.count);
    for (const mesh of meshes) updateInstances(mesh.instanceMatrix, mesh.count);
  }
  return { layer, set };
}
