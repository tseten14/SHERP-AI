import * as THREE from "three";
import {
  createCarModel,
  wheelRadius,
} from "@/components/navigation/vehicle/model";
import { frame, type Coord, type XY } from "./geo";
import { streetLayers, type StreetLayer } from "./street-inventory";
import { createPedestrian } from "./pedestrian";
import { clipRoute } from "./streaming";
import { surfaceAt } from "./terrain";
import type { World } from "./world.worker";

export const quality = {
  Low: { scale: 0.75, trees: 0.24, distance: 360 },
  Balanced: { scale: 1.45, trees: 0.63, distance: 700 },
  Sharp: { scale: 2, trees: 1, distance: 1300 },
  Ultra: { scale: 2, trees: 1, distance: 2500 },
};
export type Quality = keyof typeof quality;
export type Layers = {
  buildings: boolean;
  roads: boolean;
  vegetation: boolean;
} & Record<StreetLayer, boolean>;

export const defaultLayers: Layers = {
  buildings: true,
  roads: true,
  vegetation: true,
  furniture: true,
  transit: true,
  traffic: true,
  barriers: true,
  parking: true,
};

export function dispose(root: THREE.Object3D) {
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    mesh.geometry?.dispose();
    if (Array.isArray(mesh.material))
      mesh.material.forEach((m) => materials.add(m));
    else if (mesh.material) materials.add(mesh.material);
  });
  materials.forEach((material) => material.dispose());
}

function buildingSurface() {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "attribute float buildingDepth;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n gl_Position.z += buildingDepth * gl_Position.w;",
      );
  };
  return material;
}

function groundSurface(textureSize: number, amount: number) {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.groundScale = { value: textureSize };
    shader.uniforms.groundAmount = { value: amount };
    shader.vertexShader =
      "varying vec2 surfacePoint;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n surfacePoint = position.xz;",
      );
    shader.fragmentShader =
      "varying vec2 surfacePoint; uniform float groundScale; uniform float groundAmount;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
      vec2 p = surfacePoint * groundScale;
      float detail = fract(sin(dot(floor(p), vec2(12.9898,78.233))) * 43758.5453);
      float fade = 1.0 - smoothstep(0.4, 1.2, max(length(dFdx(p)), length(dFdy(p))));
      float broad = sin(surfacePoint.x * 0.43) * sin(surfacePoint.y * 0.53);
      diffuseColor.rgb *= 1.0 + (detail - 0.5) * groundAmount * fade + broad * groundAmount * 0.16;`,
      );
  };
  return material;
}

function contactShadow() {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { strength: { value: 0.5 } },
      vertexShader:
        "varying vec2 vUV; void main(){vUV=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
      fragmentShader:
        "varying vec2 vUV; uniform float strength; void main(){float d=length((vUV-0.5)*2.0); gl_FragColor=vec4(0.04,0.045,0.06,(1.0-smoothstep(0.16,1.0,d))*strength);}",
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.visible = false;
  return mesh;
}

export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(48, 1, 0.17, 3200);
  readonly vehicle = new THREE.Group();
  private lead?: THREE.Group;
  private readonly pedestrian = createPedestrian();
  readonly person = this.pedestrian.root;
  private readonly contact = contactShadow();
  readonly drone = new THREE.Group();
  private readonly wheelSteering: THREE.Object3D[] = [];
  private readonly wheelSpin: THREE.Object3D[] = [];
  private readonly rotors: THREE.Object3D[] = [];
  private readonly walls = buildingSurface();
  private readonly roofs = buildingSurface();
  private readonly basic = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  private readonly road = groundSurface(7, 0.12);
  private readonly path = groundSurface(11, 0.14);
  private readonly grass = groundSurface(9, 0.12);
  private readonly facade: THREE.Texture;
  private readonly urbanFacade: THREE.Texture;
  private readonly stoneFacade: THREE.Texture;
  private readonly stoneWalls = buildingSurface();
  private readonly urbanWalls: THREE.MeshLambertMaterial;
  private readonly light: THREE.DirectionalLight;
  private readonly sky = new THREE.Color("#90a9ad");
  private landscape = new THREE.Group();
  private retiring?: THREE.Group;
  private trunk?: THREE.InstancedMesh;
  private canopy?: THREE.InstancedMesh;
  private course?: THREE.Mesh;
  private pendingMeshes: World["meshes"] = [];
  private totalTrees = 0;
  private graphics: Quality = "Balanced";
  private layers: Layers = defaultLayers;
  private details = true;
  private closed = false;
  private fog: THREE.Fog;
  private readonly resize: ResizeObserver;

  constructor(readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext("webgl2", {
      antialias: true,
      alpha: false,
    });
    if (!context)
      throw Error("This browser needs WebGL 2 to render the simulation.");
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      context,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.scene.background = this.sky;
    this.fog = new THREE.Fog(this.sky, 240, 900);
    this.scene.fog = this.fog;
    const hemi = new THREE.HemisphereLight(0xe3f3ff, 0x6d7663, 1.65);
    this.light = new THREE.DirectionalLight(0xffedd4, 2.2);
    this.light.position.set(-180, 330, 190);
    this.scene.add(
      hemi,
      this.light,
      this.landscape,
      this.vehicle,
      this.person,
      this.contact,
      this.drone,
    );
    const model = createCarModel(true);
    model.rotation.x = -Math.PI / 2;
    this.vehicle.add(model);
    model.traverse((part) => {
      if (part.name.startsWith("steer_front_")) this.wheelSteering.push(part);
      if (part.name.startsWith("spin_")) this.wheelSpin.push(part);
    });
    this.vehicle.visible = false;
    this.person.visible = false;
    const shell = new THREE.MeshLambertMaterial({ color: "#b8c9b4" });
    const dark = new THREE.MeshLambertMaterial({ color: "#263834" });
    this.drone.add(
      new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.17, 0.57), shell),
    );
    const pod = new THREE.CylinderGeometry(0.09, 0.086, 0.1, 8);
    const arm = new THREE.BoxGeometry(0.06, 0.055, 0.61);
    const blade = new THREE.BoxGeometry(0.4, 0.018, 0.042);
    for (const angle of [Math.PI / 4, -Math.PI / 4]) {
      const boom = new THREE.Mesh(arm, shell);
      boom.rotation.y = angle;
      this.drone.add(boom);
    }
    for (const x of [-0.23, 0.23])
      for (const z of [-0.23, 0.23]) {
        const motor = new THREE.Mesh(pod, dark),
          propeller = new THREE.Mesh(blade, dark);
        motor.position.set(x, 0.045, z);
        propeller.position.set(x, 0.113, z);
        this.drone.add(motor, propeller);
        this.rotors.push(propeller);
      }
    this.drone.visible = false;
    const loader = new THREE.TextureLoader();
    this.facade = loader.load("/realworld/brick-1.jpg", () => this.draw());
    this.urbanFacade = loader.load("/realworld/modern-1.jpg", () =>
      this.draw(),
    );
    this.stoneFacade = loader.load("/realworld/stone-1.jpg", () => this.draw());
    for (const texture of [this.facade, this.urbanFacade, this.stoneFacade]) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      // The texturing is illustrative. Keep it visible against the mesh's vertex colours.
      texture.anisotropy = Math.min(
        12,
        this.renderer.capabilities.getMaxAnisotropy(),
      );
      Object.assign(texture, { colorSpace: "srgb" });
    }
    this.urbanWalls = buildingSurface();
    this.resize = new ResizeObserver(() => this.size());
    this.resize.observe(canvas);
    this.size();
  }

  private size() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setPixelRatio(
      Math.min(
        quality[this.graphics].scale,
        devicePixelRatio,
        Math.sqrt(
          (this.graphics === "Sharp" || this.graphics === "Ultra"
            ? 6500000
            : 4200000) /
            (w * h),
        ),
      ),
    );
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  settings(
    graphics: Quality,
    details: boolean,
    dusk: boolean,
    mode: string,
    radius: number,
  ) {
    this.details = details;
    if (this.graphics !== graphics) {
      this.graphics = graphics;
      this.size();
    }
    const q = quality[graphics];
    if (this.trunk) this.trunk.count = Math.floor(this.totalTrees * q.trees);
    if (this.canopy) this.canopy.count = Math.floor(this.totalTrees * q.trees);
    const range =
      mode === "Overview" ? Math.max(q.distance, radius * 1.8) : q.distance;
    this.camera.far = Math.max(500, range * 1.65);
    this.camera.updateProjectionMatrix();
    this.fog.near = range * 0.52;
    this.fog.far = range * 1.37;
    this.sky.set(dusk ? "#536876" : "#a9c6d8");
    this.light.intensity = dusk ? 0.85 : 2.2;
    this.light.color.set(dusk ? "#ffb988" : "#fff0de");
    const brick = details ? this.facade : null,
      glass = details ? this.urbanFacade : null;
    const stone = details ? this.stoneFacade : null;
    if (this.walls.map !== brick) {
      this.walls.map = brick;
      this.walls.needsUpdate = true;
    }
    if (this.urbanWalls.map !== glass) {
      this.urbanWalls.map = glass;
      this.urbanWalls.needsUpdate = true;
    }
    if (this.stoneWalls.map !== stone) {
      this.stoneWalls.map = stone;
      this.stoneWalls.needsUpdate = true;
    }
    this.setLayers(this.layers);
  }

  setLayers(layers: Layers) {
    this.layers = layers;
    for (const mesh of [this.landscape, this.retiring].flatMap(
      (group) => group?.children ?? [],
    )) {
      switch (mesh.name) {
        case "walls":
        case "walls-urban":
        case "walls-stone":
        case "roofs":
          mesh.visible = layers.buildings;
          break;
        case "road":
        case "path":
          mesh.visible = layers.roads;
          break;
        case "marking":
          mesh.visible = layers.roads && this.details;
          break;
        case "park":
        case "trees":
          mesh.visible = layers.vegetation;
          break;
        default:
          if (Object.hasOwn(streetLayers, mesh.name))
            mesh.visible = layers[mesh.name as StreetLayer];
      }
    }
  }

  private releaseLandscape(group: THREE.Group) {
    group.removeFromParent();
    for (const child of group.children) {
      const mesh = child as THREE.Mesh;
      mesh.geometry.dispose();
      if (mesh instanceof THREE.InstancedMesh) {
        mesh.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    }
  }

  setWorld(world: World, shift?: THREE.Vector3) {
    if (this.retiring) this.releaseLandscape(this.retiring);
    this.retiring = undefined;
    if (shift && this.landscape.children.length) {
      this.retiring = this.landscape;
      this.retiring.position.copy(shift);
      this.retiring.visible = true;
    } else this.releaseLandscape(this.landscape);
    this.landscape = new THREE.Group();
    this.landscape.visible = !this.retiring;
    this.scene.add(this.landscape);
    const order = (item: World["meshes"][number]) =>
      Math.hypot(item.positions[0], item.positions[2]) +
      (item.kind === "terrain" ? -100 : 0);
    this.pendingMeshes = [...world.meshes].sort((a, b) => order(b) - order(a));
    const n = world.trees.length;
    this.totalTrees = n;
    this.trunk = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.11, 0.18, 1, 5),
      new THREE.MeshLambertMaterial({ color: "#776b54" }),
      n,
    );
    this.canopy = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshLambertMaterial({ color: "#ffffff" }),
      n,
    );
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const [x, z, size] = world.trees[i],
        y = surfaceAt(world.grid, x, z);
      dummy.position.set(x, y + size * 0.27, z);
      dummy.scale.set(size * 0.2, size * 0.58, size * 0.2);
      dummy.updateMatrix();
      this.trunk.setMatrixAt(i, dummy.matrix);
      dummy.position.y = y + size * 0.69;
      dummy.scale.set(size * 0.24, size * 0.37, size * 0.25);
      dummy.rotation.y = i * 2.39;
      dummy.updateMatrix();
      this.canopy.setMatrixAt(i, dummy.matrix);
      this.canopy.setColorAt(
        i,
        tint.setHSL(0.26 + (i % 5) * 0.014, 0.28, 0.26 + (i % 6) * 0.022),
      );
    }
    this.trunk.name = this.canopy.name = "trees";
    this.landscape.add(this.trunk, this.canopy);
    this.setLayers(this.layers);
  }

  private uploadMeshes() {
    const start = performance.now();
    for (let i = 0; i < 24 && this.pendingMeshes.length; i++) {
      const entry = this.pendingMeshes.pop()!;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(entry.positions, 3),
      );
      geometry.setAttribute(
        "color",
        new THREE.BufferAttribute(entry.colors, 3),
      );
      if (entry.uvs.length)
        geometry.setAttribute("uv", new THREE.BufferAttribute(entry.uvs, 2));
      if (entry.depth.length)
        geometry.setAttribute(
          "buildingDepth",
          new THREE.BufferAttribute(entry.depth, 1),
        );
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      const material =
        entry.kind === "walls"
          ? this.walls
          : entry.kind === "walls-urban"
            ? this.urbanWalls
            : entry.kind === "walls-stone"
              ? this.stoneWalls
              : entry.kind === "roofs"
                ? this.roofs
                : entry.kind === "path"
                  ? this.path
                  : entry.kind === "park" || entry.kind === "terrain"
                    ? this.grass
                    : entry.kind === "road" || entry.kind === "parking"
                      ? this.road
                      : this.basic;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = entry.kind;
      this.landscape.add(mesh);
      if (performance.now() - start > 3) break;
    }
    this.setLayers(this.layers);
  }

  setRoute(world: World, points: Coord[]) {
    if (this.course) {
      this.course.removeFromParent();
      this.course.geometry.dispose();
      (this.course.material as THREE.Material).dispose();
      this.course = undefined;
    }
    if (points.length < 2) return;
    const proj = frame(world.center);
    const verts: number[] = [];
    for (const chunk of clipRoute(points.map(proj.toLocal), world.radius)) {
      const samples: XY[] = [chunk[0]];
      for (let i = 1; i < chunk.length; i++) {
        const [x, z] = samples.at(-1)!,
          [nx, nz] = chunk[i];
        const distance = Math.hypot(nx - x, nz - z);
        if (distance < 0.01) continue;
        const steps = Math.ceil(distance / 2);
        for (let j = 1; j <= steps; j++)
          samples.push([
            x + ((nx - x) * j) / steps,
            z + ((nz - z) * j) / steps,
          ]);
      }
      const edges = samples.map(([x, z], i) => {
        const before = samples[Math.max(0, i - 1)],
          after = samples[Math.min(samples.length - 1, i + 1)];
        const directions = [
          [x - before[0], z - before[1]],
          [after[0] - x, after[1] - z],
        ];
        const normals = directions.map(([a, b]) => {
          const length = Math.hypot(a, b) || 1;
          return [b / length, -a / length];
        });
        const dx = normals[0][0] + normals[1][0],
          dz = normals[0][1] + normals[1][1];
        const length = Math.hypot(dx, dz);
        const factor = 0.55 / Math.max(0.45, length);
        return [-1, 1].map((side) => {
          const a = x + dx * factor * side,
            b = z + dz * factor * side;
          return [a, surfaceAt(world.grid, a, b) + 0.48, b];
        });
      });
      for (let i = 1; i < edges.length; i++) {
        const [a, b] = edges[i - 1],
          [c, d] = edges[i];
        verts.push(...a, ...c, ...b, ...b, ...c, ...d);
      }
    }
    if (!verts.length) return;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    this.course = new THREE.Mesh(
      geom,
      new THREE.MeshBasicMaterial({ color: "#d6fa61", side: THREE.DoubleSide }),
    );
    this.scene.add(this.course);
  }

  animatePedestrian(
    distance: number,
    speed: number,
    dt: number,
    ground: number,
  ) {
    if (this.person.visible)
      this.pedestrian.move(
        distance,
        speed,
        dt,
        this.person.position.y - ground > 0.14,
      );
    const actor = this.person.visible ? this.person : this.vehicle;
    this.contact.visible = actor.visible;
    if (!actor.visible) return;
    const { x, y, z } = actor.position,
      car = actor === this.vehicle;
    this.contact.position.set(x, ground + 0.189, z);
    this.contact.rotation.z = -actor.rotation.y;
    this.contact.scale.set(car ? 2.7 : 1.05, car ? 5.7 : 0.8, 1);
    this.contact.material.uniforms.strength.value = car
      ? 0.58
      : 0.5 / (1 + Math.max(0, y - ground) * 2);
  }

  setLeadVehicle(pose: [number, number, number, number] | null) {
    if (!pose) {
      if (this.lead) this.lead.visible = false;
      return;
    }
    if (!this.lead) {
      this.lead = new THREE.Group();
      const model = createCarModel();
      model.rotation.x = -Math.PI / 2;
      model.traverse((part) => {
        if (part instanceof THREE.Mesh && part.material?.name === "body_paint")
          part.material.color.set("#c36e23");
      });
      this.lead.add(model);
      this.scene.add(this.lead);
    }
    const [x, y, z, yaw] = pose;
    this.lead.position.set(x, y + 0.075, z);
    this.lead.rotation.y = yaw;
    this.lead.visible = true;
  }

  animateActors(steering: number, travel: number, now: number) {
    if (this.vehicle.visible) {
      for (const joint of this.wheelSteering) joint.rotation.z = -steering;
      for (const wheel of this.wheelSpin)
        wheel.rotation.x = travel / wheelRadius;
    }
    if (this.drone.visible)
      this.rotors.forEach((rotor, i) => {
        rotor.rotation.y = now * (i % 2 ? 0.031 : -0.031);
      });
  }

  draw() {
    if (this.closed) return;
    if (this.pendingMeshes.length) this.uploadMeshes();
    if (this.retiring && !this.pendingMeshes.length) {
      this.releaseLandscape(this.retiring);
      this.retiring = undefined;
      this.landscape.visible = true;
    }
    if (this.course) this.course.visible = !this.retiring;
    this.renderer.render(this.scene, this.camera);
  }

  close() {
    this.closed = true;
    this.pendingMeshes = [];
    this.resize.disconnect();
    this.trunk?.dispose();
    this.canopy?.dispose();
    if (this.retiring) this.releaseLandscape(this.retiring);
    dispose(this.scene);
    this.walls.dispose();
    this.roofs.dispose();
    this.urbanWalls.dispose();
    this.road.dispose();
    this.path.dispose();
    this.grass.dispose();
    this.basic.dispose();
    this.facade.dispose();
    this.urbanFacade.dispose();
    this.stoneWalls.dispose();
    this.stoneFacade.dispose();
    this.renderer.dispose();
  }
}
