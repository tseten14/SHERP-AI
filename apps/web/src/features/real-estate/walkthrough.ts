import * as T from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { isSoftwareRenderer } from "@/lib/webgl";
import { Atmosphere } from "../realworld/environment";
import { garden, plantTrees, sampleSite } from "./landscape";
import { clamp, type XY } from "../realworld/geo";
import { architecture, base, neighborhood } from "./architecture";
import { apartmentInterior, toBuilding, type Apartment } from "./apartment";
import { furnish } from "./rooms";
import { walkable, type Block, type Site } from "./site-plan";

// Bake a soft contact mask once per layout. The shadows sit above both
// wood and rugs, so they also ground small objects away from the sun.
function contactShadows(plan: Apartment, blocks: Block[]) {
  const canvas = document.createElement("canvas");
  const { width, depth } = plan;
  canvas.width = 512;
  canvas.height = Math.round((512 * depth) / width);
  const context = canvas.getContext("2d");
  if (!context) return;
  const ratio = canvas.width / width;
  // Only paint the blurred shadow onto the floor, keeping the solid mask off-canvas.
  context.shadowOffsetX = -2 * canvas.width;
  context.shadowColor = "#2a2019";
  for (const [a, b, c, d] of blocks) {
    for (const radius of [9, 33]) {
      context.shadowBlur = radius;
      context.fillRect(
        2 * canvas.width + a * ratio,
        b * ratio,
        (c - a) * ratio,
        (d - b) * ratio,
      );
    }
  }
  const map = new T.CanvasTexture(canvas);
  Object.assign(map, { colorSpace: "srgb" });
  const plane = new T.Mesh(
    new T.PlaneGeometry(width, depth),
    new T.MeshBasicMaterial({
      map,
      depthWrite: false,
      transparent: true,
      opacity: 0.43,
    }),
  );
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(width / 2, 0.046, depth / 2);
  return plane;
}

export function walkthrough(
  canvas: HTMLCanvasElement,
  site: Site,
  year: number | null,
  track: (pos: XY, angle: number) => void,
  failed: () => void,
  onShot: (name: string | null) => void,
) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
  });
  const software = isSoftwareRenderer(renderer.getContext());
  const events = new AbortController(),
    { signal } = events;
  const camera = new T.PerspectiveCamera(50, 1, 0.045, 650);
  const scene = new T.Scene(),
    air = new Atmosphere(),
    fog = new T.Fog(0xbcd7ea);
  scene.fog = fog;
  const { center, width, depth } = site.bounds,
    scale = Math.max(width, depth, site.height);
  air.set(
    { hour: 14.8, weather: "clear", perception: false, dayOfYear: 255 },
    fog,
    Math.max(100, scale * 2),
  );
  // Match the distant ground haze to the tone-mapped sky at the horizon.
  fog.color.set("#b8cad6");
  const sun = air.sun;
  if (software) sun.shadow.mapSize.setScalar(512);
  sun.target.position.set(center[0], site.height * 0.35, center[1]);
  sun.position.copy(sun.target.position).add(new T.Vector3(-65, 89, 77));
  sun.intensity = 3.1;
  const s = Math.max(13, scale * 1.1);
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.021;
  sun.shadow.bias = -0.000075;
  sun.shadow.radius = 2;
  sun.castShadow = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.97;
  scene.add(air.hemisphere, sun, sun.target, air.sky);
  const interior = new T.Group(),
    door = new T.Group(),
    street = new T.Group();
  scene.add(interior, door);
  const textures = new Map<string, T.Texture>();
  const loader = new T.TextureLoader();
  let pending = 0,
    previous = 0;
  function draw() {
    if (!pending && !signal.aborted) pending = requestAnimationFrame(render);
  }
  function updateShadows() {
    renderer.shadowMap.needsUpdate = true;
    draw();
  }
  function texture(url: string) {
    const cached = textures.get(url);
    if (cached) return cached;
    const tex = loader.load(url, updateShadows);
    Object.assign(tex, {
      colorSpace: "srgb",
      anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    });
    textures.set(url, tex);
    return tex;
  }
  // A CPU reflection bake can stall the map and panorama sharing this tab.
  if (!software) {
    void new HDRLoader()
      .loadAsync("/realworld/daylight.hdr")
      .then((hdr) => {
        if (signal.aborted) {
          hdr.dispose();
          return;
        }
        hdr.mapping = T.EquirectangularReflectionMapping;
        scene.environment = hdr;
        Object.assign(scene, { environmentIntensity: 0.4 });
        air.setRealitySky(hdr);
        textures.set("sky", hdr);
        draw();
      })
      .catch(() => {
        /* Procedural sky and daylight remain available. */
      });
  }
  const shell = architecture(site, year);
  shell.envelope.finish(scene, texture);
  const glazing = scene.getObjectByName("glass");
  shell.door.finish(door, texture);
  scene.add(street);
  // On tight lots an orbit can put the camera behind the next house.
  // Clip only foreground neighbors. Preserve the lot, paths and selected shell.
  const surroundings = new T.Group();
  street.add(surroundings);
  neighborhood(site).finish(surroundings, texture);
  const foreground = new T.Plane(new T.Vector3(0, 0, 1), 1e3);
  renderer.localClippingEnabled = true;
  surroundings.traverse((node) => {
    if (
      node instanceof T.Mesh &&
      node.name !== "lawn" &&
      node.name !== "pavement" &&
      node.name !== "concrete"
    ) {
      node.material.clippingPlanes = [foreground];
    }
  });
  let plan: Apartment | undefined;
  let entry = false;
  let blocks: ReturnType<typeof furnish>["blocks"];
  let lamps: T.PointLight[] = [];
  let shadow: ReturnType<typeof contactShadows>;
  function fitInterior(next?: Apartment) {
    if (blocks && plan === next) return;
    interior.traverse((node) => {
      if (node instanceof T.Mesh) {
        node.geometry.dispose();
        node.material.dispose();
      }
    });
    shadow?.material.map?.dispose();
    interior.clear();
    plan = next;
    const contents: ReturnType<typeof furnish> & { lights?: XY[] } = next
      ? apartmentInterior(next, site)
      : furnish(site);
    blocks = contents.blocks;
    interior.rotation.y = next?.angle ?? 0;
    interior.position.set(next?.origin[0] ?? 0, 0, next?.origin[1] ?? 0);
    contents.mesh.finish(interior, texture);
    shadow = next ? contactShadows(next, blocks) : undefined;
    if (shadow) interior.add(shadow);
    const lights: XY[] =
      contents.lights ??
      site.rooms.map((room) => [0, (room.start + room.end) / 2]);
    lamps = lights.map(([x, z]) => {
      const light = new T.PointLight(0xffdfb2, 5.2, 7.4, 2);
      light.position.set(x, contents.ceiling - 0.63, z);
      interior.add(light);
      return light;
    });
  }
  garden(site, street);
  const leaves = texture("/realworld/deciduous-slices.webp");
  plantTrees(site, site.trees, street, leaves);
  const [lon, lat] = site.toGeo(...center);
  const aerial = new Image();
  if (lon >= -83.767 && lon <= -83.721 && lat >= 42.26 && lat <= 42.294) {
    aerial.onload = () => {
      if (signal.aborted) return;
      const canopy = sampleSite(site, aerial, scene);
      plantTrees(site, canopy, street, leaves);
      updateShadows();
    };
    aerial.src = "/realworld/ann-arbor-naip-2024.webp";
  }
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const held = new Set<string>();
  let inside = false,
    floor = 0,
    zoom = 1,
    orbit = site.portico ? 0.16 : 0.28,
    elevation = site.commercial ? 0.245 : 0.155,
    yaw = 0,
    pitch = -0.105;
  let position: XY = site.rooms[0].at;
  let transition = 0;
  let shot: {
    start: number;
    duration: number;
    sample: (t: number) => void;
  } | null = null;
  function stopShot() {
    if (!shot) return;
    shot = null;
    onShot(null);
    resize();
    draw();
  }
  // Interpolate around the measured envelope, never along a chord through it.
  function play(name: string) {
    clear();
    const start = { orbit, elevation, zoom, yaw, pitch };
    const front = orbit + Math.atan2(-Math.sin(orbit), Math.cos(orbit));
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    const poses: Record<string, number[]> = {
      "Fly-in": [front + 0.28, 0.19, 1, 3200],
      "Building orbit": [orbit + 2 * Math.PI, 0.31, 1.04, 18000],
      "Street approach": [front, 0.04, 0.64, 4900],
      "Drone reveal": [orbit + 0.76, 0.94, 1.52, 5700],
      "Slow push-in": [orbit, elevation, Math.max(0.5, zoom * 0.62), 5400],
      "Vertical crane": [orbit, 1.25, 1, 5700],
      "Exterior walkthrough": [front - 0.67, 0.06, 0.78, 7200],
      "Wide architectural view": [front + 0.55, 0.46, 1.42, 3300],
      "orbit-left": [orbit - Math.PI / 5, elevation, zoom, 550],
      "orbit-right": [orbit + Math.PI / 5, elevation, zoom, 550],
    };
    if (inside) {
      // Advance in small steps with the same collision checks as manual walking.
      let last = 0;
      shot = {
        start: performance.now(),
        duration: 6500,
        sample(t) {
          yaw = start.yaw + 0.78 * t;
          pitch = mix(start.pitch, -0.08, t);
          for (
            let remaining = (t - last) * 3.5;
            remaining > 0;
            remaining -= 0.04
          ) {
            const step = Math.min(remaining, 0.04);
            const next: XY = [
              position[0] + Math.sin(yaw) * step,
              position[1] - Math.cos(yaw) * step,
            ];
            if (!walkable(plan ?? site, blocks, next)) break;
            position = next;
          }
          last = t;
        },
      };
    } else {
      const pose = poses[name];
      if (!pose) return;
      entry = false;
      const [angle, tilt, distance, duration] = pose;
      shot = {
        start: performance.now(),
        duration,
        sample(t) {
          orbit = mix(start.orbit, angle, t);
          elevation = mix(start.elevation, tilt, t);
          zoom = mix(start.zoom, distance, t);
        },
      };
    }
    if (reduce.matches) {
      shot.sample(1);
      shot = null;
    } else {
      onShot(name);
      resize();
    }
    draw();
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(
      Math.min(
        devicePixelRatio,
        software ? 1 : shot ? 1.35 : 2,
        Math.sqrt((software ? 480000 : 3000000) / (w * h)),
      ),
    );
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    draw();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  function move(dt: number) {
    const active = (...names: string[]) =>
      Number(names.some((key) => held.has(key)));
    const horizontal = active("ArrowRight") - active("ArrowLeft"),
      vertical = active("ArrowUp") - active("ArrowDown");
    if (!inside && entry) {
      yaw += horizontal * dt * 1.5;
      pitch = clamp(pitch + vertical * dt, -0.85, 1.37);
      return;
    }
    if (!inside) {
      orbit += horizontal * dt * 1.5;
      elevation = clamp(elevation + vertical * dt, 0.04, 1.5);
      return;
    }
    yaw += horizontal * dt * 1.8;
    const forward = active("KeyW") - active("KeyS") + vertical,
      lateral = active("KeyD") - active("KeyA");
    const step = (dt * 2.25) / Math.max(1, Math.hypot(forward, lateral));
    const x =
      position[0] + (forward * Math.sin(yaw) + lateral * Math.cos(yaw)) * step;
    const z =
      position[1] + (-forward * Math.cos(yaw) + lateral * Math.sin(yaw)) * step;
    if (walkable(plan ?? site, blocks, [x, position[1]]))
      position = [x, position[1]];
    if (walkable(plan ?? site, blocks, [position[0], z]))
      position = [position[0], z];
  }
  function render(now: number) {
    pending = 0;
    if (signal.aborted) return;
    if (shot) {
      const t = clamp((now - shot.start) / shot.duration, 0, 1);
      shot.sample(t * t * (3 - 2 * t));
      if (t === 1 || reduce.matches) stopShot();
    }
    if (held.size) move(clamp((now - previous) / 1000, 0.001, 0.05));
    previous = now;
    if (inside) {
      const t = transition ? clamp((now - transition) / 660, 0, 1) : 1;
      const offset = (1 - t * t * (3 - 2 * t)) * (2.45 - position[1]);
      if (t === 1) transition = 0;
      foreground.constant = 1e3;
      camera.fov = camera.aspect < 1 ? 87 : 74;
      // Movement and collision checks stay in the floor plan's axes. Rotate
      // the eye back into the building frame only when drawing the view.
      const eye = plan ? toBuilding(plan, position) : position;
      camera.position.set(
        eye[0],
        base + floor * site.story + 1.59,
        eye[1] + offset,
      );
      camera.rotation.set(pitch * t, (plan?.angle ?? 0) - yaw * t, 0, "YXZ");
      track(position, yaw);
    } else if (entry) {
      camera.fov = camera.aspect < 1 ? 84 : 69;
      camera.position.set(0, 1.63, clamp(5.8 * zoom, 2.3, 11));
      camera.rotation.set(pitch, -yaw, 0, "YXZ");
      foreground.constant = 1e3;
    } else {
      const sin = Math.sin(orbit),
        cos = Math.cos(orbit);
      const w = Math.abs(width * cos) + Math.abs(depth * sin),
        d = Math.abs(depth * cos) + Math.abs(width * sin);
      const fit = Math.max(
        w / camera.aspect,
        site.height * Math.cos(elevation) + d * Math.sin(elevation),
      );
      // At high pitch keep the eye above the roof if it crosses the facade.
      const distance = Math.max(
        (fit * 1.32 + d * 0.42) * zoom,
        Math.min(
          (d * 0.5 + 2.5) / Math.cos(elevation),
          (site.height + 2.5) / Math.sin(elevation),
        ),
      );
      const h = Math.min(
        site.height * (camera.aspect < 1.19 ? 0.205 : 0.36),
        1.6 + site.height * Math.max(0, elevation - 0.04) * 2,
      );
      camera.fov = 51;
      camera.position.set(
        center[0] + sin * distance * Math.cos(elevation),
        h + distance * Math.sin(elevation),
        center[1] + cos * distance * Math.cos(elevation),
      );
      camera.lookAt(center[0], h, center[1]);
      foreground.normal.set(-sin, 0, -cos);
      foreground.constant = sin * center[0] + cos * center[1] + d * 0.5 + 2.2;
    }
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    if (held.size || transition || shot) draw();
  }
  function clear() {
    stopShot();
    held.clear();
    transition = 0;
  }
  function switchView(
    enter: boolean,
    level: number,
    room: number,
    next?: Apartment,
  ) {
    fitInterior(enter ? next : undefined);
    clear();
    if (enter && !inside && !level && !reduce.matches && !next)
      transition = performance.now();
    inside = enter;
    floor = level;

    const target = site.rooms[room] ?? site.rooms[0];
    const apartmentRoom = plan?.rooms[room];
    position = apartmentRoom?.at ?? target.at;
    const direction = target.right > -target.left ? 1 : -1;
    yaw = apartmentRoom?.yaw ?? direction * (room ? 1.04 : 0.51);
    pitch = room ? -0.26 : -0.204;
    if (!inside && entry) {
      yaw = 0;
      pitch = 0.115;
    }
    door.visible = !!plan || !inside || floor !== 0;
    interior.position.y = base + floor * site.story;
    lamps.forEach(
      (light) => (light.intensity = inside ? (plan ? 4.7 : 6.2) : 1.2),
    );
    if (plan) {
      // Window-side daylight and a close shadow frustum for joinery and trim.
      const target = toBuilding(plan, [plan.width / 2, plan.depth * 0.33]);
      const light = toBuilding(plan, [plan.width / 2 - 23, -65]);
      sun.target.position.set(target[0], interior.position.y + 0.5, target[1]);
      sun.position.set(light[0], interior.position.y + 39, light[1]);
      Object.assign(sun.shadow.camera, {
        left: -9,
        right: 9,
        top: 9,
        bottom: -9,
      });
    } else {
      sun.target.position.set(center[0], site.height * 0.35, center[1]);
      sun.position.copy(sun.target.position).add(new T.Vector3(-65, 89, 77));
      Object.assign(sun.shadow.camera, {
        left: -s,
        right: s,
        top: s,
        bottom: -s,
      });
    }
    sun.shadow.camera.updateProjectionMatrix();
    if (glazing instanceof T.Mesh)
      glazing.material.opacity = inside ? 0.157 : 0.56;
    air.hemisphere.intensity = inside ? (plan ? 1.05 : 1.32) : 1.56;
    renderer.toneMappingExposure = inside ? 1.1 : 0.97;
    updateShadows();
  }
  switchView(false, 0, 0);
  function arrive() {
    if (reduce.matches || inside) return;
    elevation = 0.94;
    zoom = 1.54;
    orbit = -0.36;
    play("Fly-in");
  }
  function hold(key: string, pressed: boolean) {
    if (pressed) {
      stopShot();
      held.add(key);
      transition = 0;
      draw();
    } else held.delete(key);
  }
  canvas.addEventListener("webglcontextlost", failed, { signal });
  canvas.addEventListener(
    "keydown",
    (e) => {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        ![
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
        ].includes(e.code)
      )
        return;
      e.preventDefault();
      hold(e.code, true);
    },
    { signal },
  );
  canvas.addEventListener("keyup", (e) => hold(e.code, false), { signal });
  canvas.addEventListener("blur", () => held.clear(), { signal });
  window.addEventListener("blur", clear, { signal });
  document.addEventListener("visibilitychange", clear, { signal });
  let pointer: XY | undefined;
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.isPrimary) return;
      stopShot();
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);
      pointer = [e.clientX, e.clientY];
    },
    { signal },
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (!pointer || !canvas.hasPointerCapture(e.pointerId)) return;
      const dx = (e.clientX - pointer[0]) * 0.006,
        dy = (e.clientY - pointer[1]) * 0.005;
      if (inside || entry) {
        yaw -= dx;
        pitch = clamp(pitch + dy, -1.32, 1.32);
      } else {
        orbit -= dx;
        elevation = clamp(elevation + dy, 0.035, 1.48);
      }
      pointer = [e.clientX, e.clientY];
      draw();
    },
    { signal },
  );
  canvas.addEventListener(
    "lostpointercapture",
    () => {
      pointer = undefined;
    },
    { signal },
  );
  function cameraControl(action: string) {
    if (action === "orbit-left" || action === "orbit-right") {
      if (!inside) play(action);
      return;
    }
    stopShot();
    if (action === "entry") {
      entry = true;
      yaw = 0;
      pitch = 0.115;
      zoom = 1;
    }
    if (
      action === "orbit-left" ||
      action === "orbit-right" ||
      action === "exterior"
    )
      entry = false;

    if (action === "zoom-in" || action === "zoom-out")
      zoom = clamp(zoom * (action === "zoom-in" ? 0.85 : 1 / 0.85), 0.48, 2.4);
    if (action === "exterior") {
      elevation = site.commercial ? 0.245 : 0.155;
      orbit = site.portico ? 0.16 : 0.28;
      zoom = 1;
    }
    draw();
  }
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!inside) {
        e.preventDefault();
        cameraControl(e.deltaY < 0 ? "zoom-in" : "zoom-out");
      }
    },
    { passive: false, signal },
  );
  return {
    switchView,
    play,
    stopShot,
    arrive,
    cameraControl,
    hold,
    dispose() {
      events.abort();
      aerial.onload = null;
      observer.disconnect();
      cancelAnimationFrame(pending);
      scene.traverse((node) => {
        if (node instanceof T.Mesh) {
          node.geometry.dispose();
          node.material.dispose();
          node.customDepthMaterial?.dispose();
          if (
            node instanceof T.InstancedMesh &&
            "dispose" in node &&
            typeof node.dispose === "function"
          )
            node.dispose();
        }
      });
      shadow?.material.map?.dispose();
      for (const tex of textures.values()) tex.dispose();
      air.dispose();
      renderer.dispose();
    },
  };
}
