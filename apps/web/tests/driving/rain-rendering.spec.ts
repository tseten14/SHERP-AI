import { test, expect } from "@playwright/test";
import { PerspectiveCamera, Scene, type WebGLRenderer } from "three";
import { Precipitation } from "../../src/features/realworld/environment";
import { PavementReflection } from "../../src/features/realworld/pavement-reflection";

test("rain follows simulation time and switches cleanly to snow and clear skies", () => {
  const scene = new Precipitation();
  const camera = new PerspectiveCamera();
  scene.set("rain", false);
  scene.update(camera, 3.25);
  expect(scene.rain.visible).toBe(true);
  expect(scene.points.visible).toBe(false);
  expect(scene.rain.material.depthWrite).toBe(false);
  const drops = scene.rain.geometry.getAttribute("drop");
  expect(scene.rain.geometry.instanceCount).toBe(drops.count);
  camera.position.x += 12;
  scene.update(camera, 3.25);
  expect(scene.rain.material.uniforms.elapsed.value).toBe(3.25);
  scene.set("rain", true);
  expect(scene.rain.geometry.instanceCount).toBeLessThan(drops.count);
  scene.set("snow", false);
  expect(scene.points.visible).toBe(true);
  expect(scene.rain.visible).toBe(false);
  scene.set("clear", false);
  expect(scene.points.visible || scene.rain.visible).toBe(false);
});

test("wet road tracks camera motion between consecutive draws, preserves shadows and releases its texture", () => {
  const wet = new PavementReflection();
  const camera = new PerspectiveCamera(48, 1.7, 0.6, 2000);
  camera.position.set(1, 4, 10);
  const scene = new Scene();
  const draws: number[] = [];
  const originalTarget = {};
  let target: unknown = originalTarget;
  const renderer = {
    domElement: { clientWidth: 1440 },
    getContext: () => ({
      getExtension: () => ({}),
      getParameter: () => "hardware",
    }),
    getRenderTarget: () => target,
    setRenderTarget: (next: unknown) => {
      target = next;
    },
    shadowMap: { autoUpdate: true, needsUpdate: false },
    render: (_scene: Scene, mirror: PerspectiveCamera) => {
      draws.push(mirror.position.x);
      expect(mirror.position.y).toBe(-4);
      expect(mirror.far).toBeLessThan(camera.far);
      expect(renderer.shadowMap.autoUpdate).toBe(false);
    },
  };
  const draw = (enabled = true) =>
    wet.update(renderer as unknown as WebGLRenderer, scene, camera, 0, enabled);
  draw();
  const texture = wet.image.value;
  expect(texture?.generateMipmaps).toBe(true);
  camera.position.x += 0.1;
  draw();
  camera.rotateY(0.2);
  draw();
  expect(draws).toEqual([1, 1.1, 1.1]);
  expect(wet.image.value).toBe(texture);
  expect(target).toBe(originalTarget);
  expect(renderer.shadowMap.autoUpdate).toBe(true);
  draw(false);
  expect(wet.image.value).toBeNull();
  expect(wet.strength.value).toBe(0);
  renderer.domElement.clientWidth = 390;
  draw();
  expect(draws).toHaveLength(3);
});
