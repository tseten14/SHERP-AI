import * as T from "/three.module.js";
import Noise from "/noise.js";

export async function measure() {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setSize(800, 450);
  renderer.shadowMap.enabled = true;
  document.body.append(renderer.domElement);
  const scene = new T.Scene();
  scene.background = new T.Color(0xb1cee3);
  const camera = new T.PerspectiveCamera(55, 800 / 450, 0.1, 180);
  const sun = new T.DirectionalLight(0xffedd2, 3);
  sun.position.set(15, 35, 10);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -35,
    right: 35,
    top: 35,
    bottom: -35,
  });
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun, new T.HemisphereLight(0xcce5ff, 0x544b3e, 1.7));
  function box(x, y, z, w, h, d, color) {
    const mesh = new T.Mesh(
      new T.BoxGeometry(w, h, d),
      new T.MeshStandardMaterial({ color }),
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  }
  box(0, -0.7, 0, 100, 1, 100, 0x75845c);
  const road = box(0, -0.1, 0, 9, 0.2, 90, 0xffffff);
  const noise = new Noise(41);
  const pixels = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 4096; i++) {
    const v = 48 + 18 * noise.GetNoise((i % 64) * 35, (i >> 6) * 35);
    pixels.set([v, v, v, 255], i * 4);
  }
  const asphalt = new T.DataTexture(pixels, 64, 64);
  asphalt.wrapS = asphalt.wrapT = T.RepeatWrapping;
  asphalt.repeat.set(3, 30);
  asphalt.colorSpace = T.SRGBColorSpace;
  asphalt.needsUpdate = true;
  road.material.map = asphalt;
  for (let z = -32; z <= 32; z += 8) {
    box(0, 0.02, z, 0.12, 0.04, 3, 0xf6de94);
    for (const side of [-1, 1]) {
      const h = 6 + ((z + 32) % 5);
      box(side * 11, h / 2, z, 8, h, 6, 0x996e5a);
      for (let floor = 2; floor < h; floor += 2)
        for (let offset = -2; offset <= 2; offset += 2)
          box(side * 6.96, floor, z + offset, 0.12, 1.1, 1.3, 0x536d81);
    }
  }
  box(2, 0.8, 1, 1.9, 0.75, 4.4, 0x2a658c);
  box(2, 1.36, 0.8, 1.65, 0.55, 2.2, 0x394e5b);
  for (const x of [1, 3])
    for (const z of [-0.45, 2.4]) {
      const wheel = new T.Mesh(
        new T.CylinderGeometry(0.37, 0.37, 0.24, 20),
        new T.MeshStandardMaterial({ color: 0x202020 }),
      );
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.4, z);
      scene.add(wheel);
    }
  const intervals = [];
  let last;
  for (let i = 0; i < 75; i++) {
    await new Promise(requestAnimationFrame);
    const now = performance.now();
    if (i > 15) intervals.push(now - last);
    last = now;
    camera.position.set(4 + 9 * Math.sin(i / 22), 5 + i / 25, 16 - i / 5);
    camera.lookAt(0, 1, -5);
    renderer.render(scene, camera);
  }
  intervals.sort((a, b) => a - b);
  const gl = renderer.getContext();
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  return {
    frames: intervals.length,
    viewport: [800, 450],
    medianMs: intervals[Math.floor(intervals.length / 2)],
    p95Ms: intervals[Math.floor(intervals.length * 0.95)],
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    renderer: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
    webgpuAdapter: !!(await navigator.gpu?.requestAdapter()),
  };
}
