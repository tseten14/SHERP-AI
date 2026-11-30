import { drivingSurfaces } from "./driving-surface";
import * as THREE from "three";
import {
  createCarModel,
  wheelRadius,
} from "@/components/navigation/vehicle/model";
import { frame, type Coord, type XY } from "./geo";
import {
  Atmosphere,
  Precipitation,
  type SceneEnvironment,
} from "./environment";
import { reflectionLayer } from "./pavement-reflection";
import { MappedLighting } from "./mapped-lighting";
import { RealityCapture } from "./reality-capture";
import { RealityMaterials } from "./reality-materials";
import { GroundFinish, roadWear } from "./ground-finish";
import { validationLines, type ValidationLayer } from "./spatial-diagnostics";
import { facadeNames } from "./sign-atlas";
import { Skyline } from "./skyline";
import { TerrainContext } from "./terrain-context";
import type { Paving } from "./ground-mesh";
import { TreeLayer } from "./vegetation";
import { ScannerView } from "./scanner-view";
import { Orthophoto } from "./orthophoto";
import { PerceptionOverlay } from "./perception";
import { defaultPopulation, type Population } from "./population";
import { ObservedTraffic } from "./observed-traffic";
import { emptyTransit, type TransitSnapshot } from "./transit-observations";
import { AmbientTraffic } from "./ambient-traffic";
import type { MobileObstacle } from "./mobility-contact";
import { streetLayers, type StreetLayer } from "./street-inventory";
import { PlayerModel } from "./player-model";
import type { PlayerProfile } from "./player-vehicle";
import { clipRoute, uploadRank } from "./streaming";
import { surfaceAt } from "./terrain";
import type { World } from "./world.worker";

export const quality = {
  Low: { scale: 0.75, treeDetail: 20, distance: 360 },
  Balanced: { scale: 1.45, treeDetail: 80, distance: 700 },
  Sharp: { scale: 2, treeDetail: 250, distance: 1300 },
  Ultra: { scale: 2, treeDetail: 450, distance: 2500 },
  "Reality+": { scale: 1.6, treeDetail: 160, distance: 2100 },
  "Reality View": { scale: 1.6, treeDetail: 110, distance: 1400 },
};
export type Quality = keyof typeof quality;
export function realityProfile(id: Quality) {
  return id === "Reality+" || id === "Reality View";
}
export type Layers = {
  buildings: boolean;
  roads: boolean;
  vegetation: boolean;
  imagery: boolean;
} & Record<StreetLayer, boolean>;

export const defaultLayers: Layers = {
  buildings: true,
  roads: true,
  vegetation: true,
  imagery: true,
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

function buildingSurface(
  profile: "masonry" | "industrial" | "retail" = "masonry",
) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: profile === "industrial" ? 0.67 : 0.86,
    metalness: profile === "industrial" ? 0.25 : 0,
  });
  material.customProgramCacheKey = () => profile;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "attribute float buildingDepth;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n gl_Position.z += buildingDepth * gl_Position.w;",
      );
    if (profile !== "masonry") {
      shader.vertexShader =
        "varying vec2 wallCoord;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n wallCoord = uv;",
        );
      const finish =
        profile === "industrial"
          ? `float rib = abs(fract(wallCoord.x * 15.) - 0.5);
           float fade = 1. - smoothstep(.02,.09,fwidth(wallCoord.x));
           diffuseColor.rgb *= 1. - .24 * (1.-smoothstep(.01,.16,rib)) * fade;`
          : `vec2 bay = fract(wallCoord);
           float glass = smoothstep(.03,.09,bay.x) * (1.-smoothstep(.91,.97,bay.x))
             * smoothstep(.14,.18,wallCoord.y) * (1.-smoothstep(.79,.85,wallCoord.y));
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12,.22,.26) * (1.+.18*bay.y), glass);
           float fascia = smoothstep(.84,.88,wallCoord.y)*(1.-smoothstep(.96,1.,wallCoord.y));
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.13,.17,.16), fascia);`;
      shader.fragmentShader =
        "varying vec2 wallCoord;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          "#include <color_fragment>\n" + finish,
        );
    }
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

function asphaltSurface() {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.92,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  material.normalScale.setScalar(0.34);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec2 mappedLane;\n" +
      shader.vertexShader.replace(
        "#include <uv_vertex>",
        `
      #include <uv_vertex>
      mappedLane=uv;
      #ifdef USE_MAP
        vMapUv = position.xz * 0.25;
      #endif
      #ifdef USE_NORMALMAP
        vNormalMapUv = position.xz * 0.25;
      #endif
    `,
      );
    // Maintain the road hierarchy even when the reference texture is pale.
    shader.fragmentShader =
      "varying vec2 mappedLane;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
      #ifdef USE_MAP
        diffuseColor.rgb *= mix(vec3(0.34), texture2D(map, vMapUv).rgb, 0.62);
      #endif
      ${roadWear}
    `,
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
  readonly playerModel: PlayerModel;
  private readonly contact = contactShadow();
  readonly drone = new THREE.Group();
  private readonly wheelSteering: THREE.Object3D[] = [];
  private readonly wheelSpin: THREE.Object3D[] = [];
  private readonly rotors: THREE.Object3D[] = [];
  private readonly droneProxy = new THREE.Group();
  private droneDetail?: THREE.Group;
  private droneRequested = false;
  private landmarkTexture?: THREE.Texture;
  private landmarkPhoto?: THREE.MeshStandardMaterial;
  private readonly walls = buildingSurface();
  private readonly roofs = buildingSurface();
  private readonly basic = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  private readonly road = asphaltSurface();
  private readonly asphaltColor: THREE.Texture;
  private readonly asphaltNormal: THREE.Texture;
  private readonly industrial = buildingSurface("industrial");
  private readonly retail = buildingSurface("retail");
  private readonly water = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.24,
  });
  private readonly atmosphere = new Atmosphere();
  private readonly precipitation = new Precipitation();
  private readonly perception = new PerceptionOverlay();
  private readonly scanner = new ScannerView();
  private mode = "Overview";
  private traffic?: AmbientTraffic;
  private readonly observed = new ObservedTraffic();
  private population: Population = defaultPopulation;
  private populationHour = 14;
  private observedCount = 0;
  private observedSampleTime = 0;
  private focusX = 0;
  private focusZ = 0;
  private appliedPopulationHour = 14;
  private elapsed = 0;
  private range = 700;
  private environment: SceneEnvironment = {
    hour: 13,
    weather: "clear",
    perception: false,
  };
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private scale = 1;
  private lastDraw = 0;
  private averageFrame = 16;
  private lastAdapt = 0;
  private readonly path = groundSurface(11, 0.14);
  private readonly grass = groundSurface(9, 0.12);
  private readonly lighting = new MappedLighting();
  private readonly capture = new RealityCapture(
    () => this.draw(),
    () => this.configureTrees(),
  );
  private readonly lawn = groundSurface(9, 0.12);
  private readonly groundFinish: GroundFinish;
  private validation?: ReturnType<typeof validationLines>;
  private signage?: ReturnType<typeof facadeNames>;
  private signs: World["signs"] = [];
  readonly skyline = new Skyline();
  private readonly terrainContext: TerrainContext;
  private readonly paving = new Map<string, THREE.Material>();
  private reality?: RealityMaterials;
  private sceneOverlays = true;
  private center?: Coord;
  private grid?: World["grid"];
  private readonly ortho = new Orthophoto(
    () => this.draw(),
    () => this.renderer.capabilities.getMaxAnisotropy(),
  );
  private readonly facade: THREE.Texture;
  private readonly urbanFacade: THREE.Texture;
  private readonly stoneFacade: THREE.Texture;
  private readonly stoneWalls = buildingSurface();
  private readonly urbanWalls: THREE.MeshStandardMaterial;
  private readonly sky = new THREE.Color("#90a9ad");
  private landscape = new THREE.Group();
  private retiring?: THREE.Group;
  /** Streaming handoff keeps the previous ground until the new terrain is on the GPU. */
  private awaitTerrain = false;
  private treeLayer?: TreeLayer;
  private course?: THREE.Mesh;
  private pendingMeshes: World["meshes"] = [];
  private graphics: Quality = "Balanced";
  private layers: Layers = defaultLayers;
  private details = true;
  private closed = false;
  private experimental: THREE.Object3D | null = null;
  private experimentalToken = 0;
  private pilotPlace?: { longitude: number; latitude: number };
  private detailedStreet = true;
  private fog: THREE.Fog;
  private readonly resize: ResizeObserver;
  private viewportWidth = 0;
  private viewportHeight = 0;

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
    this.groundFinish = new GroundFinish(
      () => this.draw(),
      this.renderer.capabilities.getMaxAnisotropy(),
    );
    for (const [surface, kind] of [
      [this.grass, "terrain"],
      [this.lawn, "lawn"],
    ] as const) {
      this.ortho.attach(surface);
      this.capture.attachGround(surface);
      this.groundFinish.attach(surface, kind);
    }
    for (const kind of ["concrete", "pavers", "gravel"] satisfies Paving[]) {
      const surface = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
      this.groundFinish.attach(surface, kind);
      this.paving.set(kind, surface);
    }
    this.terrainContext = new TerrainContext(this.grass, () => this.draw());
    this.scene.add(this.terrainContext.mesh, this.skyline.group);
    this.capture.attachRoof(this.roofs);
    this.scene.add(this.capture.canopy, this.lighting.group);
    for (const obj of [
      this.atmosphere.sky,
      this.atmosphere.sun,
      this.atmosphere.hemisphere,
    ])
      obj.layers.enable(reflectionLayer);
    this.scene.background = this.sky;
    this.fog = new THREE.Fog(this.sky, 240, 900);
    this.scene.fog = this.fog;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.add(
      this.atmosphere.hemisphere,
      this.atmosphere.sun,
      this.atmosphere.sun.target,
      this.atmosphere.sky,
      this.precipitation.points,
      this.perception.lines,
      this.scanner.group,
      this.landscape,
      this.vehicle,
      this.contact,
      this.drone,
    );
    const model = createCarModel(true);
    model.rotation.x = -Math.PI / 2;
    this.vehicle.add(model);
    this.playerModel = new PlayerModel(this.vehicle, model);
    model.traverse((part) => {
      if (part.name.startsWith("steer_front_")) this.wheelSteering.push(part);
      if (part.name.startsWith("spin_")) this.wheelSpin.push(part);
    });
    this.vehicle.visible = false;
    const shell = new THREE.MeshLambertMaterial({ color: "#b8c9b4" });
    const dark = new THREE.MeshLambertMaterial({ color: "#263834" });
    this.drone.add(this.droneProxy);
    this.droneProxy.add(
      new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.17, 0.57), shell),
    );
    const pod = new THREE.CylinderGeometry(0.09, 0.086, 0.1, 8);
    const arm = new THREE.BoxGeometry(0.06, 0.055, 0.61);
    const blade = new THREE.BoxGeometry(0.4, 0.018, 0.042);
    for (const angle of [Math.PI / 4, -Math.PI / 4]) {
      const boom = new THREE.Mesh(arm, shell);
      boom.rotation.y = angle;
      this.droneProxy.add(boom);
    }
    for (const x of [-0.23, 0.23])
      for (const z of [-0.23, 0.23]) {
        const motor = new THREE.Mesh(pod, dark),
          propeller = new THREE.Mesh(blade, dark);
        motor.position.set(x, 0.045, z);
        propeller.position.set(x, 0.113, z);
        this.droneProxy.add(motor);
        this.drone.add(propeller);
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
    this.asphaltColor = loader.load("/realworld/asphalt-color.webp", () =>
      this.draw(),
    );
    this.asphaltNormal = loader.load("/realworld/asphalt-normal.webp", () =>
      this.draw(),
    );
    for (const texture of [this.asphaltColor, this.asphaltNormal]) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = Math.min(
        8,
        this.renderer.capabilities.getMaxAnisotropy(),
      );
    }
    Object.assign(this.asphaltColor, { colorSpace: "srgb" });
    this.road.map = this.asphaltColor;
    this.road.normalMap = this.asphaltNormal;
    this.urbanWalls = buildingSurface();
    this.urbanWalls.roughness = 0.47;
    this.vehicle.traverse((part) => {
      if (part instanceof THREE.Mesh) part.castShadow = true;
    });
    this.setEnvironment(this.environment);
    this.resize = new ResizeObserver(() => {
      if (this.size()) this.draw();
    });
    this.resize.observe(canvas);
    this.size();
  }

  private size() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return false;
    const pixelBudget =
      this.graphics === "Sharp" || this.graphics === "Ultra"
        ? 6500000
        : 4200000;
    const ratio =
      Math.min(
        quality[this.graphics].scale,
        devicePixelRatio,
        Math.sqrt(pixelBudget / (w * h)),
      ) * this.scale;
    if (
      this.viewportWidth === w &&
      this.viewportHeight === h &&
      this.renderer.getPixelRatio() === ratio
    )
      return false;
    this.viewportWidth = w;
    this.viewportHeight = h;
    this.renderer.setDrawingBufferSize(w, h, ratio);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    return true;
  }

  settings(
    graphics: Quality,
    details: boolean,
    _dusk: boolean,
    mode: string,
    radius: number,
  ) {
    this.mode = mode;
    this.details = details;
    if (this.graphics !== graphics) {
      this.graphics = graphics;
      if (realityProfile(graphics) && !this.reality)
        this.reality = new RealityMaterials(
          this.asphaltColor,
          this.asphaltNormal,
          () => this.refreshReality(),
        );
      if (this.reality)
        this.reality.streetDetail.value = this.detailedStreet ? 1 : 0;
      this.refreshReality();
      this.scale = 1;
      this.averageFrame = 16;
      this.size();
    }
    const q = quality[graphics];
    const range =
      mode === "Overview" ? Math.max(q.distance, radius * 1.8) : q.distance;
    this.camera.far = Math.max(500, range * 1.65);
    this.camera.updateProjectionMatrix();
    this.range = range;
    this.setEnvironment(this.environment);
    this.renderer.shadowMap.enabled =
      graphics === "Sharp" || graphics === "Ultra" || realityProfile(graphics);
    this.atmosphere.sun.castShadow = this.renderer.shadowMap.enabled;
    const normalMap =
      graphics === "Low" || !details ? null : this.asphaltNormal;
    if (this.road.normalMap !== normalMap) {
      this.road.normalMap = normalMap;
      this.road.needsUpdate = true;
    }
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
    for (const group of [this.retiring, this.landscape])
      for (const child of group?.children ?? []) {
        if (child instanceof THREE.Mesh)
          child.material = this.surface(child.name);
      }
    this.setLayers(this.layers);
  }

  setLayers(layers: Layers) {
    this.layers = layers;
    if (
      this.graphics === "Reality+" &&
      layers.buildings &&
      this.details &&
      !this.signage
    ) {
      this.signage = facadeNames(this.signs);
      if (this.signage) this.scene.add(this.signage.mesh);
    }
    if (this.signage)
      this.signage.mesh.visible =
        this.graphics === "Reality+" &&
        layers.buildings &&
        this.details &&
        this.sceneOverlays;
    this.capture.canopy.visible = layers.vegetation;
    this.capture.setEnabled(realityProfile(this.graphics) && layers.imagery);
    this.ortho.setEnabled(layers.imagery);
    this.groundFinish.setImagery(layers.imagery);
    this.terrainContext.setImagery(layers.imagery);
    this.skyline.configure(
      this.graphics === "Reality+" && layers.buildings && layers.imagery,
      this.range,
    );
    for (const group of [this.landscape, this.retiring])
      for (const mesh of group?.children ?? []) this.setVisible(mesh);
  }

  /**
   * Show a cached Depth Anything 3 mesh. The file is produced offline by
   * data-pipeline/depth-anything3.py. A missing cache leaves the original scene.
   */
  setStreetDetail(enabled: boolean) {
    this.detailedStreet = enabled;
    if (this.reality) this.reality.streetDetail.value = enabled ? 1 : 0;
    this.draw();
  }

  setExperimentalGround(
    enabled: boolean,
    report: (status: "off" | "shown" | "missing") => void = () => {},
  ) {
    this.experimentalToken += 1;
    const token = this.experimentalToken;
    if (!enabled) {
      this.experimental?.removeFromParent();
      report("off");
      return;
    }
    if (this.experimental) {
      this.scene.add(this.experimental);
      report("shown");
      this.draw();
      return;
    }
    void (async () => {
      try {
        const [mesh, place] = await Promise.all([
          fetch("/realworld/da3-pilot/ground.glb"),
          fetch("/realworld/da3-pilot/placement.json"),
        ]);
        if (!mesh.ok || !place.ok) throw Error("missing");
        const buffer = await mesh.arrayBuffer();
        const located = (await place.json()) as {
          longitude?: number;
          latitude?: number;
        };
        if (
          typeof located.longitude !== "number" ||
          typeof located.latitude !== "number"
        )
          throw Error("missing");
        const { GLTFLoader } = await import(
          "three/examples/jsm/loaders/GLTFLoader.js"
        );
        const gltf = await new Promise<{ scene: THREE.Group }>(
          (resolve, reject) =>
            new GLTFLoader().parse(
              buffer,
              "/realworld/da3-pilot/",
              resolve,
              reject,
            ),
        );
        if (this.closed || token !== this.experimentalToken) {
          dispose(gltf.scene);
          return;
        }
        const material = new THREE.MeshStandardMaterial({
          color: "#e4d2b0",
          roughness: 0.84,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        });
        gltf.scene.name = "DA3 pilot";
        gltf.scene.traverse((part) => {
          if (part instanceof THREE.Mesh) {
            part.material = material;
            part.receiveShadow = true;
          }
        });
        this.pilotPlace = {
          longitude: located.longitude,
          latitude: located.latitude,
        };
        this.experimental = gltf.scene;
        this.scene.add(gltf.scene);
        this.seatExperimental();
        report("shown");
        this.draw();
      } catch {
        if (!this.closed && token === this.experimentalToken) report("missing");
      }
    })();
  }

  /** The cached mesh is already in local east/up/south metres around the photograph. */
  private seatExperimental() {
    if (!this.experimental || !this.pilotPlace || !this.center || !this.grid)
      return;
    const [x, z] = frame(this.center).toLocal([
      this.pilotPlace.longitude,
      this.pilotPlace.latitude,
    ]);
    this.experimental.position.set(x, surfaceAt(this.grid, x, z) + 0.04, z);
  }

  private setVisible(mesh: THREE.Object3D) {
    const layers = this.layers;
    switch (mesh.name) {
      case "facade-trim":
        mesh.visible =
          layers.buildings && realityProfile(this.graphics) && this.details;
        break;
      case "landmark-photo":
      case "landmark-architecture":
      case "entrance":
      case "walls":
      case "walls-house":
      case "walls-civic":
      case "walls-urban":
      case "walls-stone":
      case "walls-industrial":
      case "walls-retail":
      case "roofs":
        mesh.visible = layers.buildings;
        break;
      case "road":
      case "concrete":
      case "brick-paving":
      case "pavers":
      case "gravel":
      case "path":
        mesh.visible = layers.roads;
        break;
      case "marking":
        mesh.visible = layers.roads && this.details;
        break;
      case "park":
      case "lawn":
      case "trees":
        mesh.visible = layers.vegetation;
        break;
      default:
        if (Object.hasOwn(streetLayers, mesh.name))
          mesh.visible = layers[mesh.name as StreetLayer];
    }
  }

  private releaseLandscape(group: THREE.Group) {
    group.removeFromParent();
    for (const child of group.children) {
      if (child instanceof TreeLayer) child.dispose();
      else (child as THREE.Mesh).geometry.dispose();
    }
  }

  setWorld(world: World, shift?: THREE.Vector3) {
    this.signage?.dispose();
    this.signage = undefined;
    this.signs = world.signs;
    this.grid = world.grid;
    this.center = world.center;
    this.seatExperimental();
    this.lighting.setWorld(world);
    this.capture.setWindow(world.center, world.radius);
    this.capture.setTrees(
      world.trees,
      (x, z) => surfaceAt(world.grid, x, z),
      world.colliders,
    );
    this.reality?.anchor(...world.center);
    this.groundFinish.setWindow(world.center, world.radius);
    this.terrainContext.setWindow(world.center, world.grid, (ground) => {
      this.skyline.setWindow(
        world.source === "openfreemap" || !ground
          ? undefined
          : {
              center: world.center,
              radius: world.radius,
              activeIds: new Set(
                world.colliders.flatMap((c) =>
                  c.sourceId ? [c.sourceId] : [],
                ),
              ),
              ground,
            },
      );
    });
    const priorTraffic = shift ? this.traffic : undefined;
    const previous = this.traffic;
    this.scanner.setWorld(world.colliders);
    this.ortho.setWindow(world.center, world.radius);
    this.traffic = new AmbientTraffic(world);
    this.observed.setWindow(world.center, world.radius);
    this.focusX = 0;
    this.focusZ = 0;
    this.observedCount = 0;
    this.updatePopulation();
    if (priorTraffic) this.traffic.continueFrom(priorTraffic);
    previous?.dispose();
    this.scene.add(this.traffic.group);
    if (this.retiring) this.releaseLandscape(this.retiring);
    this.retiring = undefined;
    if (shift && this.landscape.children.length) {
      this.retiring = this.landscape;
      this.retiring.position.copy(shift);
      this.retiring.visible = true;
    } else this.releaseLandscape(this.landscape);
    this.landscape = new THREE.Group();
    this.awaitTerrain = Boolean(
      this.retiring && world.meshes.some((mesh) => mesh.kind === "terrain"),
    );
    this.landscape.visible = !this.retiring;
    this.scene.add(this.landscape);
    this.pendingMeshes = [...world.meshes].sort(
      (a, b) =>
        uploadRank(b.kind, b.positions[0] ?? 0, b.positions[2] ?? 0) -
        uploadRank(a.kind, a.positions[0] ?? 0, a.positions[2] ?? 0),
    );
    this.treeLayer = new TreeLayer(
      world.trees,
      (x, z) => surfaceAt(world.grid, x, z),
      frame(world.center).toGeo,
    );
    this.configureTrees();
    this.treeLayer.traverse((child) => child.layers.enable(reflectionLayer));
    this.landscape.add(this.treeLayer);
    this.setLayers(this.layers);
  }

  private surface(kind: string): THREE.Material {
    const finish =
      realityProfile(this.graphics) && this.details
        ? this.reality?.byKind.get(kind)
        : undefined;
    if (finish) return finish;
    if (kind === "landmark-photo") {
      if (!this.landmarkPhoto) {
        this.landmarkPhoto = new THREE.MeshStandardMaterial({
          color: "#b9ac96",
          side: THREE.DoubleSide,
          roughness: 0.92,
          alphaTest: 0.45,
        });
        this.landmarkTexture = new THREE.TextureLoader().load(
          "/realworld/capture/campus-facades.webp",
          (texture) => {
            if (this.closed || !this.landmarkPhoto) return;
            Object.assign(texture, { colorSpace: "srgb" });
            this.landmarkPhoto.map = texture;
            this.landmarkPhoto.color.set("#ffffff");
            this.landmarkPhoto.needsUpdate = true;
            this.draw();
          },
        );
      }
      return this.landmarkPhoto;
    }
    if (kind === "brick-paving") return this.groundFinish.brickPaving();
    const paving = this.paving.get(kind);
    if (paving) return paving;
    switch (kind) {
      case "walls-house":
      case "walls-civic":
      case "walls":
        return this.walls;
      case "walls-urban":
        return this.urbanWalls;
      case "walls-stone":
        return this.stoneWalls;
      case "walls-industrial":
        return this.industrial;
      case "walls-retail":
        return this.retail;
      case "water":
        return this.water;
      case "roofs":
        return this.roofs;
      case "path":
        return this.path;
      case "lawn":
        return this.lawn;
      case "park":
      case "terrain":
        return this.grass;
      case "road":
        return this.road;
      default:
        return this.basic;
    }
  }

  private configureTrees() {
    const atlas = realityProfile(this.graphics) ? this.reality?.foliage : null;
    this.treeLayer?.configure(
      atlas ?? null,
      realityProfile(this.graphics)
        ? (x, z) => this.capture.surveyShape(x, z)
        : undefined,
    );
  }

  private refreshReality() {
    if (this.closed) return;
    const enabled = realityProfile(this.graphics);
    const sky = enabled ? (this.reality?.sky ?? null) : null;
    this.scene.environment = sky;
    this.atmosphere.setRealitySky(sky);
    this.renderer.toneMapping = enabled
      ? THREE.ACESFilmicToneMapping
      : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = enabled ? 1.04 : 1;
    if (this.center) this.reality?.anchor(...this.center);
    this.configureTrees();
    this.setEnvironment(this.environment);
    this.draw();
  }

  showValidation(world: World | undefined, layer: ValidationLayer) {
    this.validation?.dispose();
    this.validation = world ? validationLines(world, layer) : undefined;
    if (this.validation) this.scene.add(this.validation.lines);
  }
  setSceneOverlays(visible: boolean) {
    this.sceneOverlays = visible;
    if (this.signage)
      this.signage.mesh.visible =
        visible &&
        this.graphics === "Reality+" &&
        this.layers.buildings &&
        this.details;
    if (this.course) this.course.visible = visible && !this.retiring;
  }

  /** Tighten the near plane with altitude so roads and ground do not fight in the depth buffer. */
  private fitClip() {
    if (!this.grid) return;
    const ground = surfaceAt(
      this.grid,
      this.camera.position.x,
      this.camera.position.z,
    );
    const clearance = Math.max(
      0.4,
      Math.abs(this.camera.position.y - ground),
    );
    const near = Math.min(6, Math.max(0.12, clearance * 0.02));
    const next = this.camera.near + (near - this.camera.near) * 0.35;
    if (Math.abs(this.camera.near - next) <= 0.004) return;
    this.camera.near = next;
    this.camera.updateProjectionMatrix();
  }

  private groundQueued() {
    return this.pendingMeshes.some((mesh) => uploadRank(mesh.kind, 0, 0) < 0);
  }

  private finishHandoff() {
    if (!this.retiring) return;
    this.releaseLandscape(this.retiring);
    this.retiring = undefined;
    this.awaitTerrain = false;
    this.landscape.visible = true;
  }

  private uploadMeshes(budgetMs = 3, limit = 24) {
    const start = performance.now();
    for (let i = 0; i < limit && this.pendingMeshes.length; i++) {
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
      const material = this.surface(entry.kind);
      const mesh = new THREE.Mesh(geometry, material);
      if (
        entry.kind.startsWith("walls") ||
        entry.kind === "roofs" ||
        entry.kind === "facade-trim"
      )
        mesh.layers.enable(reflectionLayer);
      mesh.name = entry.kind;
      mesh.castShadow =
        entry.kind.startsWith("walls") || entry.kind === "roofs";
      mesh.receiveShadow = true;
      this.setVisible(mesh);
      this.landscape.add(mesh);
      if (performance.now() - start > budgetMs) break;
    }
  }

  private updateDroneAsset() {
    const detailed =
      this.drone.visible && this.graphics !== "Low" && this.details;
    if (detailed && !this.droneRequested) {
      this.droneRequested = true;
      // The small procedural airframe is immediately usable while the detailed
      // synthetic asset is fetched. No GLB/parser is needed outside flight.
      void import("three/examples/jsm/loaders/GLTFLoader.js")
        .then(({ GLTFLoader }) =>
          new GLTFLoader().loadAsync("/realworld/survey-drone.glb"),
        )
        .then(({ scene }) => {
          if (this.closed) {
            dispose(scene);
            return;
          }
          this.droneDetail = scene;
          scene.traverse((part) => {
            if (part instanceof THREE.Mesh) part.castShadow = true;
          });
          this.drone.add(scene);
          this.draw();
        })
        .catch(() => {
          /* Keep the local procedural model if the asset is unavailable. */
        });
    }
    this.droneProxy.visible = !detailed || !this.droneDetail;
    if (this.droneDetail) this.droneDetail.visible = detailed;
  }

  get solarHeight() {
    return this.atmosphere.solarHeight;
  }

  setEnvironment(options: SceneEnvironment) {
    options = { ...options, latitude: this.center?.[1] };
    this.environment = options;
    this.populationHour = options.hour;
    if (Math.floor(options.hour) !== this.appliedPopulationHour) {
      this.appliedPopulationHour = Math.floor(options.hour);
      this.updatePopulation();
    }
    this.reality?.weather(options);
    this.capture.setLighting(1.04 - (this.reality?.night.value ?? 0) * 0.95);
    Object.assign(this.scene, {
      environmentIntensity: realityProfile(this.graphics)
        ? 0.035 +
          (1 - (this.reality?.night.value ?? 0)) *
            (options.weather === "clear" ? 0.55 : 0.36)
        : 1,
    });
    this.atmosphere.set(options, this.fog, this.range);
    this.precipitation.set(options.weather, this.graphics === "Low");
    this.road.roughness = options.weather === "rain" ? 0.32 : 0.92;
    this.road.color.set(options.weather === "rain" ? "#aab1b3" : "#ffffff");
    this.perception.lines.visible = options.perception;
  }

  setPopulation(config: Population) {
    this.population = config;
    if (!config.enabled) this.setTransit(emptyTransit("unconfigured"));
    this.applyObserved();
    this.updatePopulation();
  }
  private updatePopulation() {
    const budget = this.observedCount
      ? {
          ...this.population,
          maxVehicles: Math.max(
            0,
            this.population.maxVehicles - this.observedCount,
          ),
        }
      : this.population;
    this.traffic?.setPopulation(
      budget,
      this.populationHour,
      this.focusX,
      this.focusZ,
    );
  }
  focusPopulation(x: number, z: number) {
    if (
      !this.population.enabled ||
      Math.hypot(x - this.focusX, z - this.focusZ) <
        Math.max(55, this.population.radius * 0.32)
    )
      return;
    this.focusX = x;
    this.focusZ = z;
    this.updatePopulation();
  }
  setTransit(packet: TransitSnapshot) {
    this.observed.receive(packet);
    this.applyObserved();
  }
  private applyObserved() {
    this.observedSampleTime = Date.now();
    const actors = this.observed.sample(
      this.observedSampleTime,
      [this.focusX, this.focusZ],
      this.population.radius,
      this.population.enabled && this.population.vehicles > 0
        ? this.population.maxVehicles
        : 0,
    );
    this.traffic?.setObserved(actors);
    if (this.observedCount !== actors.length) {
      this.observedCount = actors.length;
      this.updatePopulation();
    }
  }
  get populationCounts() {
    const simulated = this.traffic?.counts ?? {
      vehicles: 0,
      pedestrians: 0,
      parked: 0,
      historical: 0,
    };
    return {
      ...simulated,
      observed: this.observed.actors.length,
      feed: this.observed.status,
      lastUpdate: this.observed.lastUpdate,
      age:
        this.observed.lastUpdate === null
          ? null
          : Math.max(
              0,
              Math.floor((Date.now() - this.observed.lastUpdate) / 1000),
            ),
    };
  }

  get captureStatus() {
    return this.capture.diagnostics;
  }

  get trafficActors() {
    return this.traffic?.actors ?? [];
  }

  stepTraffic(dt: number, ego?: MobileObstacle) {
    this.elapsed += dt;
    if (this.population.enabled && this.observed.hasFixes) this.applyObserved();
    this.traffic?.step(dt, ego);
  }

  pickSurface(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || !this.landscape.visible) return null;
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((clientY - rect.top) / rect.height) * 2,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.raycaster.far = this.camera.far;
    const hit = this.raycaster.intersectObjects(
      this.landscape.children.filter((child) => child.visible),
      true,
    )[0];
    const actorHit = this.traffic?.pickActor(this.raycaster);
    if (actorHit && (!hit || actorHit.distance < hit.distance)) return actorHit;
    return hit
      ? {
          kind: hit.object.name,
          point: hit.point.toArray() as [number, number, number],
        }
      : null;
  }

  setRoute(world: World, points: Coord[], reserveForPlayback: boolean) {
    if (this.course) {
      this.course.removeFromParent();
      this.course.geometry.dispose();
      (this.course.material as THREE.Material).dispose();
      this.course = undefined;
    }
    const proj = frame(world.center);
    const chunks = clipRoute(points.map(proj.toLocal), world.radius);
    const decks = drivingSurfaces(world.roads, (x, z) =>
      surfaceAt(world.grid, x, z),
    );
    if (this.traffic?.reservePlayback(reserveForPlayback ? chunks : []))
      this.updatePopulation();
    if (points.length < 2) return;
    const verts: number[] = [];
    for (const chunk of chunks) {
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
          const floor = surfaceAt(world.grid, a, b);
          const y = decks.hasDecks
            ? decks.sample(
                a,
                b,
                floor,
                undefined,
                Math.atan2(after[0] - before[0], before[1] - after[1]),
              ).height
            : floor;
          return [a, y + 0.48, b];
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
    this.course.visible = this.sceneOverlays;
    this.scene.add(this.course);
  }

  positionVehicleContact(ground: number, p: PlayerProfile) {
    this.contact.visible = this.vehicle.visible;
    if (!this.contact.visible) return;
    this.contact.position.set(
      this.vehicle.position.x,
      ground + 0.18,
      this.vehicle.position.z,
    );
    this.contact.rotation.z = -this.vehicle.rotation.y;
    this.contact.scale.set(p.width * 1.35, p.bodyLength * 1.23, 1);
    this.contact.material.uniforms.strength.value = 0.54;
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
        wheel.rotation.x = -travel / wheelRadius;
    }
    if (this.drone.visible)
      this.rotors.forEach((rotor, i) => {
        rotor.rotation.y = now * (i % 2 ? 0.031 : -0.031);
      });
  }

  draw(interpolation = 1) {
    if (this.closed) return;
    if (this.observed.hasFixes && Date.now() - this.observedSampleTime > 1000)
      this.applyObserved();
    if (this.retiring && this.awaitTerrain) {
      const start = performance.now();
      while (this.groundQueued() && performance.now() - start < 10)
        this.uploadMeshes(3, 64);
      if (!this.groundQueued()) this.finishHandoff();
    }
    if (!(this.retiring && this.awaitTerrain)) {
      if (this.pendingMeshes.length) this.uploadMeshes();
      else this.skyline.advance();
    }
    if (this.retiring && !this.pendingMeshes.length) this.finishHandoff();
    if (this.course) this.course.visible = this.sceneOverlays && !this.retiring;
    this.treeLayer?.animate(this.elapsed);
    this.treeLayer?.update(
      this.camera,
      quality[this.graphics].treeDetail * this.scale * this.scale,
      this.fog.far,
      performance.now(),
    );
    this.traffic?.refresh(
      interpolation,
      this.camera.position.x,
      this.camera.position.z,
      this.camera.position.y,
      this.graphics === "Low" || this.scale <= 0.77,
    );
    const scanActor = this.mode === "Drone" ? this.drone : this.vehicle;
    // Ego objects retain their world pose in first-person modes.
    this.scanner.draw(
      this.environment.perception && this.mode !== "Overview",
      scanActor.position,
      this.mode === "Drone" ? 0 : 1.4,
      performance.now(),
    );
    this.updateDroneAsset();
    this.atmosphere.follow(this.camera, this.elapsed);
    this.precipitation.update(this.camera, this.elapsed);
    if (this.environment.perception) {
      this.perception.begin();
      const add = (
        kind: "vehicle" | "pedestrian" | "drone",
        actor: THREE.Object3D | undefined,
        offset = 0,
      ) => {
        if (actor?.visible)
          this.perception.actor(
            kind,
            actor.position.x,
            actor.position.y + offset,
            actor.position.z,
            actor.rotation.y,
            0,
          );
      };
      add("vehicle", this.vehicle);
      add("vehicle", this.lead);
      add("drone", this.drone, -0.16);
      this.traffic?.forEachActor(this.perception.actor);
      this.perception.end();
    }
    const now = performance.now();
    const delta = now - this.lastDraw;
    this.lastDraw = now;
    if (
      (this.graphics === "Balanced" || realityProfile(this.graphics)) &&
      delta > 4 &&
      delta < 220
    ) {
      this.averageFrame += 0.035 * (delta - this.averageFrame);
      if (now - this.lastAdapt > 2400) {
        const next =
          this.averageFrame > 31
            ? Math.max(0.62, this.scale - 0.1)
            : this.averageFrame < 18
              ? Math.min(1, this.scale + 0.05)
              : this.scale;
        if (next !== this.scale) {
          this.scale = next;
          this.size();
        }
        this.lastAdapt = now;
      }
    }
    // Resizing WebGL clears its drawing buffer. Present only after the final size is set.
    this.lighting.update(
      this.camera.position,
      this.environment.hour,
      realityProfile(this.graphics) && this.layers.furniture,
      this.atmosphere.solarHeight,
    );
    if (this.reality && this.grid)
      this.reality.reflection.update(
        this.renderer,
        this.scene,
        this.camera,
        surfaceAt(this.grid, this.camera.position.x, this.camera.position.z) +
          0.075,
        realityProfile(this.graphics) &&
          this.environment.weather === "rain" &&
          this.layers.roads,
      );
    this.fitClip();
    this.renderer.render(this.scene, this.camera);
  }

  close() {
    this.closed = true;
    this.pendingMeshes = [];
    this.resize.disconnect();
    this.traffic?.dispose();
    this.traffic?.group.removeFromParent();
    this.atmosphere.dispose();
    this.signage?.dispose();
    this.validation?.dispose();
    this.skyline.dispose();
    this.terrainContext.dispose();
    this.ortho.dispose();
    this.reality?.dispose();
    this.capture.dispose();
    this.lighting.dispose();
    this.landmarkTexture?.dispose();
    this.landmarkPhoto?.dispose();
    this.asphaltColor.dispose();
    this.asphaltNormal.dispose();
    this.industrial.dispose();
    this.retail.dispose();
    this.water.dispose();
    this.releaseLandscape(this.landscape);
    if (this.retiring) this.releaseLandscape(this.retiring);
    if (this.experimental) dispose(this.experimental);
    this.playerModel.dispose();
    dispose(this.scene);
    this.walls.dispose();
    this.roofs.dispose();
    this.urbanWalls.dispose();
    this.road.dispose();
    this.path.dispose();
    this.grass.dispose();
    this.lawn.dispose();
    this.groundFinish.dispose();
    for (const material of this.paving.values()) material.dispose();
    this.basic.dispose();
    this.facade.dispose();
    this.urbanFacade.dispose();
    this.stoneWalls.dispose();
    this.stoneFacade.dispose();
    this.renderer.dispose();
  }
}
