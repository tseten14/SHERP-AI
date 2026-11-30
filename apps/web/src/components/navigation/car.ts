import * as THREE from "three";
import { MercatorCoordinate, type CustomLayerInterface } from "maplibre-gl";
import type { Coord } from "./routes";
import { perception } from "./perception";
import { parkedMotion, type VehicleMotion } from "./vehicle/motion";
import {
  createCarModel,
  defaultPaint,
  egoAsset,
  wheelRadius,
  wheelbase,
} from "./vehicle/model";

function rig(root: THREE.Object3D) {
  const body = root.getObjectByName("chassis");
  const steering = ["l", "r"].map((side) =>
    root.getObjectByName("steer_front_" + side),
  );
  const wheels = ["front_l", "front_r", "rear_l", "rear_r"].map((wheel) =>
    root.getObjectByName("spin_" + wheel),
  );
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material)
      ? object.material
      : [object.material])
      materials.add(material);
  });
  const materialsNamed = (name: string) =>
    [...materials].filter(
      (m): m is THREE.MeshStandardMaterial =>
        m.name === name && m instanceof THREE.MeshStandardMaterial,
    );
  return {
    root,
    body,
    steering,
    wheels,
    paint: materialsNamed("body_paint"),
    tail: materialsNamed("tail_light"),
    left: materialsNamed("indicator_left"),
    right: materialsNamed("indicator_right"),
    dispose() {
      root.removeFromParent();
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}

function shadow() {
  return new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 6.0),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      vertexShader: `
        varying vec2 p;
        void main() {
          p = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 p;
        void main() {
          float distance = dot(p, p);
          float fade = (1.0 - smoothstep(0.22, 0.93, distance)) * 0.35;
          gl_FragColor = vec4(0.09, 0.12, 0.16, fade);
        }
      `,
    }),
  );
}

export function vehicle() {
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const car = new THREE.Group();
  const ground = shadow();
  const sensors = perception();
  let model = rig(createCarModel());
  let paint = defaultPaint;
  let currentMotion = parkedMotion;
  let pitch = 0;
  let roll = 0;
  let tailPower = 0.6;
  let leftPower = 0.03;
  let rightPower = 0.03;
  let disposed = false;
  let pose: { at: Coord; bearing: number } | null = null;
  let renderer: THREE.WebGLRenderer | undefined;
  ground.position.z = -0.028;
  car.add(ground, model.root);
  scene.add(
    car,
    sensors.group,
    new THREE.HemisphereLight(0xe9f5ff, 0xb49b82, 2.15),
  );
  const light = new THREE.DirectionalLight(0xfff1d9, 3.1);
  light.position.set(-4, 6, 10);
  const rim = new THREE.DirectionalLight(0xadcfff, 1.2);
  rim.position.set(4, -5, 4);
  scene.add(light, rim);

  function applyModel() {
    if (model.body) model.body.rotation.set(pitch, roll, 0);
    for (const pivot of model.steering)
      if (pivot) pivot.rotation.z = -currentMotion.steering;
    for (const wheel of model.wheels)
      if (wheel)
        wheel.rotation.x =
          (-currentMotion.travel / wheelRadius) % (2 * Math.PI);
    for (const material of model.tail) material.emissiveIntensity = tailPower;
    for (const material of model.left) material.emissiveIntensity = leftPower;
    for (const material of model.right) material.emissiveIntensity = rightPower;
  }

  function applyPaint() {
    for (const material of model.paint) {
      material.color.set(paint);
      material.emissive.copy(material.color);
    }
  }

  const local = new THREE.Matrix4();
  const rotation = new THREE.Matrix4();
  const scale = new THREE.Vector3();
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
      void import("three/examples/jsm/loaders/GLTFLoader.js")
        .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(egoAsset))
        .then(({ scene: loaded }) => {
          const next = rig(loaded);
          if (disposed || !next.body) {
            next.dispose();
            return;
          }
          model.dispose();
          model = next;
          car.add(model.root);
          applyPaint();
          applyModel();
          if (pose) map.triggerRepaint();
        })
        .catch(() => {
          // The procedural car is ready even if the asset is blocked or offline.
        });
    },
    render(_, args) {
      if (!pose || !renderer) return;
      const p = MercatorCoordinate.fromLngLat(pose.at, 0.033);
      const s = p.meterInMercatorCoordinateUnits();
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
      disposed = true;
      sensors.dispose();
      renderer?.dispose();
      model.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
    },
  };
  return {
    layer,
    sensors,
    setPaint(color: string) {
      if (paint === color) return false;
      paint = color;
      applyPaint();
      return true;
    },
    set(
      at: Coord | null,
      bearing = 0,
      showBody = true,
      motion: VehicleMotion = parkedMotion,
      dt = 0,
    ) {
      const moved = at
        ? pose?.at[0] !== at[0] ||
          pose?.at[1] !== at[1] ||
          pose?.bearing !== bearing ||
          car.visible !== showBody
        : pose !== null;
      const blend = dt ? 1 - Math.exp(-dt / 110) : 1;
      const lean = Math.min(
        0.065,
        Math.max(
          -0.065,
          ((motion.speed ** 2 * Math.tan(motion.steering)) / wheelbase) * 0.011,
        ),
      );
      const nose = Math.min(
        0.058,
        Math.max(-0.058, motion.acceleration * 0.009),
      );
      const nextPitch =
        Math.abs(nose - pitch) < 0.0005 ? nose : pitch + (nose - pitch) * blend;
      const nextRoll =
        Math.abs(lean - roll) < 0.0005 ? lean : roll + (lean - roll) * blend;
      const brake = motion.braking || motion.acceleration < -1.2;
      const nextTail = brake ? 3.1 : 0.6;
      const lit = Math.floor(motion.time * 2.8) % 2 === 0;
      const nextLeft = motion.signal < 0 && lit ? 2.4 : 0.03;
      const nextRight = motion.signal > 0 && lit ? 2.4 : 0.03;
      const animated =
        showBody &&
        (motion.travel !== currentMotion.travel ||
          motion.steering !== currentMotion.steering ||
          nextPitch !== pitch ||
          nextRoll !== roll ||
          nextTail !== tailPower ||
          nextLeft !== leftPower ||
          nextRight !== rightPower);
      if (!moved && !animated) return false;
      currentMotion = motion;
      pitch = nextPitch;
      roll = nextRoll;
      tailPower = nextTail;
      leftPower = nextLeft;
      rightPower = nextRight;
      applyModel();
      car.visible = showBody;
      pose = at ? { at, bearing } : null;
      return true;
    },
  };
}

export type VehicleLayer = ReturnType<typeof vehicle>;
