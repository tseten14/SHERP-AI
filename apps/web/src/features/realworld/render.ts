import { facadeInventory, fitFacades } from "./facade-layout";
import { FacadeRelief } from "./facade-relief";
import { contactShadows } from "./contact-shadows";
import * as THREE from "three";
import { isSoftwareRenderer } from "@/lib/webgl";
import {
  createCarModel,
  wheelRadius,
} from "@/components/navigation/vehicle/model";
import { campus, frame, type Coord, type XY } from "./geo";
import {
  Atmosphere,
  Precipitation,
  type SceneEnvironment,
} from "./environment";
import { reflectionLayer } from "./pavement-reflection";
import { MappedLighting } from "./mapped-lighting";
import { RealityCapture } from "./reality-capture";
import { RealityMaterials } from "./reality-materials";
import { loadStudioSurface } from "./studio-surface";
import { GroundFinish, roadWear } from "./ground-finish";
import { validationLines, type ValidationLayer } from "./spatial-diagnostics";
import { facadeNames } from "./sign-atlas";
import { Skyline } from "./skyline";
import { TerrainContext } from "./terrain-context";
import { roadLift, type Paving } from "./ground-mesh";
import { TreeLayer } from "./vegetation";
import { ScannerView } from "./scanner-view";
import { Orthophoto } from "./orthophoto";
import { dimensions, grip } from "./driving-decisions";
import { PerceptionOverlay } from "./perception";
import { defaultPopulation, type Population } from "./population";
import { ObservedTraffic } from "./observed-traffic";
import { emptyTransit, type TransitSnapshot } from "./transit-observations";
import { AmbientTraffic } from "./ambient-traffic";
import type { MobileActor, MobileObstacle } from "./mobility-contact";
import { streetLayers, type StreetLayer } from "./street-inventory";
import { PlayerModel } from "./player-model";
import type { PlayerProfile } from "./player-vehicle";
import { uploadRank } from "./streaming";
import { surfaceAt } from "./terrain";
import { TripoStreet } from "./tripo-street";
import { addStreetFixture, isStreetBatch, planStreetBatches } from "./street-batches";
import { enhancedAssetsEnabled } from "./tripo-assets";
import type { World } from "./world.worker";

export const quality = {
  Low: { scale: 0.75, treeDetail: 34, distance: 360 },
  Balanced: { scale: 1.25, treeDetail: 80, distance: 700 },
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

/** Default “Layers & graphics” toggles for Ann Arbor drive / explore sessions. */
export const defaultLayers: Layers = {
  buildings: true,
  roads: true,
  vegetation: true,
  imagery: true,
  furniture: true,
  transit: true,
  traffic: false,
  barriers: false,
  parking: true,
};

export type ReconstructionView =
  | "off"
  | "depth"
  | "points"
  | "confidence"
  | "semantic"
  | "florence";

/** Shown by default in Layers & graphics (SAM 3 class sheet for the DA3 pilot frame). */
export const defaultReconstructionView: ReconstructionView = "semantic";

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

// Bias by fixed depth units only. Slope-scaled offsets at street level can
// pull the terrain in front of the kerb or a painted line through a wheel.
function groundSurface(textureSize: number, amount: number, bias: number) {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetUnits: bias,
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

function asphaltSurface(phase: { value: THREE.Vector2 }) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.92,
    polygonOffset: true,
    polygonOffsetUnits: 2,
  });
  material.normalScale.setScalar(0.34);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.roadPhase = phase;
    shader.vertexShader =
      "uniform vec2 roadPhase; varying vec2 mappedLane;\n" +
      shader.vertexShader.replace(
        "#include <uv_vertex>",
        `
      #include <uv_vertex>
      mappedLane=uv;
      vec2 roadMeters=(modelMatrix*vec4(position,1.)).xz+roadPhase;
      #ifdef USE_MAP
        vMapUv = roadMeters * 0.25;
      #endif
      #ifdef USE_NORMALMAP
        vNormalMapUv = roadMeters * 0.25;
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
        diffuseColor.rgb *= mix(vec3(0.23), texture2D(map, vMapUv).rgb, 0.72);
      #endif
      ${roadWear}
    `,
      );
  };
  return material;
}

/** Give prepared Reality+ scenes a sharper starting buffer. Both budgets adapt to frame time. */
class FrameQuality {
  ratio = 1;
  maxRatio = 1;
  private minRatio = 1;
  private samples: number[] = [];
  private fast = 0;
  private slow = 0;
  private cooldown = 2;
  private ready = false;

  fit(width: number, height: number, ceiling: number, reset: boolean, offline = false) {
    const pixels = Math.max(1, width * height);
    this.maxRatio = Math.min(ceiling, globalThis.devicePixelRatio || 1);
    this.minRatio = Math.min(0.72, this.maxRatio);
    const budget = offline ? 5_200_000 : 2_400_000;
    const start = Math.max(
      this.minRatio,
      Math.min(this.maxRatio, offline ? 2 : 1.5, Math.sqrt(budget / pixels)),
      Math.min(1, this.maxRatio),
    );
    if (!this.ready || reset) {
      this.ratio = start;
      this.samples = [];
      this.fast = this.slow = 0;
      this.cooldown = 2;
      this.ready = true;
    } else
      this.ratio = Math.max(this.minRatio, Math.min(this.maxRatio, this.ratio));
    return this.ratio;
  }

  relief() {
    return Math.min(1, this.ratio / Math.min(1, this.maxRatio));
  }

  /** Returns true when the drawing buffer should be resized. */
  update(seconds: number) {
    if (seconds <= 0 || seconds > 0.25) {
      this.samples = [];
      this.cooldown = 2;
      return false;
    }
    if ((this.cooldown -= seconds) > 0) return false;
    this.samples.push(seconds);
    const time = this.samples.reduce((sum, sample) => sum + sample, 0);
    if (time < 1) return false;
    const fps = this.samples.length / time;
    const hitches = this.samples.filter((sample) => sample > 0.034).length;
    this.samples = [];
    const ratio = this.ratio;
    this.slow = fps < 48 || hitches > 2 ? this.slow + 1 : 0;
    const next = Math.min(this.maxRatio, ratio + 0.125);
    this.fast = hitches === 0 && fps * (ratio / next) ** 2 > 52 ? this.fast + 1 : 0;
    if (this.slow >= 2 && ratio > this.minRatio + 0.01) {
      this.ratio = Math.max(this.minRatio, ratio - 0.125);
      this.cooldown = 2;
      this.fast = this.slow = 0;
      return true;
    }
    if (this.fast >= 8 && ratio < this.maxRatio - 0.01) {
      this.ratio = next;
      this.cooldown = 3;
      this.fast = this.slow = 0;
      return true;
    }
    return false;
  }
}

export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(48, 1, 0.17, 3200);
  private readonly trafficFrustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  readonly vehicle = new THREE.Group();
  private lead?: THREE.Group;
  readonly playerModel: PlayerModel;
  private readonly contact = contactShadows(1);
  private readonly wheelSteering: THREE.Object3D[] = [];
  private readonly wheelSpin: THREE.Object3D[] = [];
  private landmarkTexture?: THREE.Texture;
  private landmarkBitmap?: ImageBitmap;
  private landmarkPhoto?: THREE.MeshStandardMaterial;
  private landmarkRequest?: AbortController;
  private readonly walls = buildingSurface();
  private readonly roofs = buildingSurface();
  private readonly basic = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  private readonly laneMarking = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetUnits: -4,
  });
  private readonly roadPhase = { value: new THREE.Vector2() };
  private readonly road = asphaltSurface(this.roadPhase);
  private readonly pavementBoxes: THREE.Mesh[] = [];
  private readonly culledPavement: THREE.Mesh[] = [];
  private readonly asphaltColor: THREE.Texture;
  private readonly asphaltNormal: THREE.Texture;
  private readonly foliageAtlas: THREE.Texture;
  private foliageReady = false;
  private readonly industrial = buildingSurface("industrial");
  private readonly retail = buildingSurface("retail");
  private readonly water = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.24,
  });
  private readonly atmosphere = new Atmosphere();
  private readonly precipitation = new Precipitation();
  readonly perception = new PerceptionOverlay();
  private readonly scanner = new ScannerView();
  private traffic?: AmbientTraffic;
  private readonly observed = new ObservedTraffic();
  private population: Population = defaultPopulation;
  private populationHour = 14;
  private observedCount = 0;
  private observedSampleTime = 0;
  private focusX = 0;
  private trafficEgo?: MobileObstacle;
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
  private lastDraw = 0;
  private lastShadowDraw = -Infinity;
  private readonly shadowEye = new THREE.Vector3(Infinity, Infinity, Infinity);
  private readonly hardwareShadows: boolean;
  private renderingFrames = true;
  private resizePending = false;
  private readonly frame = new FrameQuality();
  private readonly path = groundSurface(11, 0.14, 1);
  private readonly grass = groundSurface(9, 0.12, 9);
  private readonly lighting = new MappedLighting();
  private readonly capture = new RealityCapture(
    () => this.redrawWhenIdle(),
    () => this.configureTrees(),
  );
  private readonly lawn = groundSurface(9, 0.12, 6);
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
    () => this.redrawWhenIdle(),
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
  /** Number of distant batches that may remain queued when the scene changes. */
  private handoffRemaining = 0;
  private treeLayer?: TreeLayer;
  private pendingMeshes: World["meshes"] = [];
  private streetBatches?: ReturnType<typeof planStreetBatches>;
  private preload: "assets" | "upload" | "ready" | null = null;
  private texturesLoading = false;
  private campusWarmup: "cold" | "pending" | "done" = "cold";
  private readonly textureManager = new THREE.LoadingManager(() => {
    this.texturesLoading = false;
    if (this.campusWarmup === "pending") this.warmCampus();
  });
  // Start with basic materials until the session applies its rendering profile.
  private graphics: Quality = "Low";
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
      powerPreference: "high-performance",
    });
    if (!context)
      throw Error("This browser needs WebGL 2 to render the simulation.");
    this.hardwareShadows = !isSoftwareRenderer(context);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      context,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.scene.add(this.relief.mesh);
    this.textureManager.onStart = () => {
      this.texturesLoading = true;
    };
    const loader = new THREE.TextureLoader(this.textureManager);
    this.foliageAtlas = loader.load(
      "/realworld/deciduous-slices.webp", () => {
        if (this.closed) return;
        this.foliageReady = true;
        this.configureTrees();
        this.redrawWhenIdle();
      },
    );
    Object.assign(this.foliageAtlas, { colorSpace: "srgb" });
    this.foliageAtlas.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    this.groundFinish = new GroundFinish(
      () => this.redrawWhenIdle(),
      this.renderer.capabilities.getMaxAnisotropy(),
      loader,
    );
    for (const [surface, kind] of [
      [this.grass, "terrain"],
      [this.lawn, "lawn"],
    ] as const) {
      this.ortho.attach(surface);
      this.capture.attachGround(surface);
      this.groundFinish.attach(surface, kind);
    }
    for (const kind of ["concrete", "road-concrete", "pavers", "gravel"] satisfies Paving[]) {
      const surface = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
      this.groundFinish.attach(surface, kind);
      this.paving.set(kind, surface);
    }
    this.terrainContext = new TerrainContext(this.grass, () => this.redrawWhenIdle());
    this.scene.add(this.terrainContext.mesh, this.skyline.group);
    // Keep roof photography continuous beyond the downtown detail crop.
    this.ortho.attach(this.roofs);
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
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.add(
      this.atmosphere.hemisphere,
      this.atmosphere.sun,
      this.atmosphere.sun.target,
      this.atmosphere.sky,
      this.precipitation.points,
      this.precipitation.rain,
      this.perception.lines,
      this.scanner.group,
      this.landscape,
      this.vehicle,
      this.contact,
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
    this.facade = loader.load("/realworld/brick-1.jpg", () => this.redrawWhenIdle());
    this.urbanFacade = loader.load("/realworld/modern-1.jpg", () =>
      this.redrawWhenIdle(),
    );
    this.stoneFacade = loader.load("/realworld/stone-1.jpg", () => this.redrawWhenIdle());
    for (const texture of [this.facade, this.urbanFacade, this.stoneFacade]) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      // The texturing is illustrative. Keep it visible against the mesh's vertex colours.
      texture.anisotropy = Math.min(
        12,
        this.renderer.capabilities.getMaxAnisotropy(),
      );
      Object.assign(texture, { colorSpace: "srgb" });
    }
    this.asphaltColor = loadStudioSurface(loader, "asphalt-color.webp", () =>
      this.redrawWhenIdle(),
    );
    this.asphaltNormal = loadStudioSurface(loader, "asphalt-normal.webp", () =>
      this.redrawWhenIdle(),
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
      // ResizeObserver can run just after the animation callback. Defer
      // clearing the buffer until we can present the next frame at its new
      // size, instead of running a second full city and reflection pass.
      if (this.renderingFrames) this.resizePending = true;
      else if (this.size()) this.draw();
    });
    this.resize.observe(canvas);
    this.size();
  }

  private size(resetQuality = false) {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return false;
    const offline = this.preload !== null && this.graphics === "Reality+" && this.hardwareShadows;
    const ratio = this.frame.fit(
      w,
      h,
      offline ? 2 : quality[this.graphics].scale,
      resetQuality,
      offline,
    );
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

  get viewport() {
    return { width: this.viewportWidth, height: this.viewportHeight };
  }

  settings(graphics: Quality, details: boolean) {
    this.details = details;
    if (this.graphics !== graphics) {
      const landmarkResolutionChanged =
        (this.graphics === "Low") !== (graphics === "Low");
      this.graphics = graphics;
      if (this.usesStreetMaterials() && !this.reality)
        this.reality = new RealityMaterials(
          this.asphaltColor,
          this.asphaltNormal,
          () => this.refreshReality(),
          enhancedAssetsEnabled,
          this.textureManager,
        );
      if (this.reality)
        this.reality.streetDetail.value = this.detailedStreet ? 1 : 0;
      this.refreshReality();
      this.size(true);
      if (landmarkResolutionChanged && this.landmarkPhoto)
        void this.loadLandmarkTexture(this.landmarkPhoto);
    }
    const q = quality[graphics];
    const range = q.distance;
    this.camera.far = Math.max(500, range * 1.65);
    this.camera.updateProjectionMatrix();
    this.range = range;
    this.setEnvironment(this.environment);
    this.renderer.shadowMap.enabled =
      this.hardwareShadows &&
      (this.usesStreetMaterials() || graphics === "Sharp" || graphics === "Ultra");
    this.atmosphere.sun.castShadow = this.renderer.shadowMap.enabled;
    this.renderer.shadowMap.needsUpdate = true;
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

  private readonly relief = new FacadeRelief();
  private facadeStyles = facadeInventory([]);
  private readonly tripoStreet = new TripoStreet();

  setLayers(layers: Layers) {
    this.layers = layers;
    this.relief.mesh.visible = this.usesStreetMaterials() && this.details && layers.buildings;
    this.tripoStreet.invalidate();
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
    this.capture.setEnabled(
      this.graphics !== "Low" && layers.imagery,
      realityProfile(this.graphics),
    );
    this.ortho.setEnabled(layers.imagery);
    this.groundFinish.setImagery(layers.imagery);
    this.terrainContext.setImagery(layers.imagery);
    this.skyline.configure(
      this.graphics === "Reality+" && layers.buildings && layers.imagery,
      this.range,
    );
    for (const group of [this.landscape, this.retiring])
      for (const mesh of group?.children ?? []) this.setVisible(mesh);
    this.renderer.shadowMap.needsUpdate = true;
  }

  /**
   * Show a cached Depth Anything 3 mesh. The file is produced offline by
   * data-pipeline/depth-anything3.py. A missing cache leaves the original scene.
   */
  setStreetDetail(enabled: boolean) {
    this.detailedStreet = enabled;
    if (this.reality) this.reality.streetDetail.value = enabled ? 1 : 0;
    this.redrawWhenIdle();
  }

  setExperimentalGround(
    enabled: boolean,
    report: (status: "off" | "withheld" | "missing") => void = () => {},
  ) {
    this.experimentalToken += 1;
    if (!enabled) {
      this.experimental?.removeFromParent();
      report("off");
      return;
    }
    // The cached sheet is relative depth from one photograph. It is not drawn
    // over the mapped road.
    void fetch("/realworld/da3-pilot/placement.json")
      .then((response) => {
        if (!response.ok) throw Error("missing");
        report("withheld");
      })
      .catch(() => {
        if (!this.closed) report("missing");
      });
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
          layers.buildings && this.graphics !== "Low" && this.details;
        break;
      case "landmark-photo":
      case "landmark-architecture":
      case "entrance":
      case "walls":
      case "walls-house":
      case "walls-civic":
      case "walls-munger":
      case "walls-urban":
      case "walls-stone":
      case "walls-industrial":
      case "walls-retail":
      case "roofs":
        mesh.visible = layers.buildings;
        break;
      case "road":
      case "concrete":
      case "road-concrete":
      case "brick-paving":
      case "pavers":
      case "gravel":
      case "path":
        mesh.visible = layers.roads;
        break;
      case "marking":
        mesh.visible = layers.roads;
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
      else if (isStreetBatch(child)) child.dispose();
      else (child as THREE.Mesh).geometry.dispose();
    }
  }

  setWorld(world: World, shift?: THREE.Vector3, ego?: MobileObstacle) {
    this.streetBatches = undefined;
    this.preload = null;
    this.tripoStreet.clearWindow();
    this.relief.setWorld(world.meshes);
    this.facadeStyles = facadeInventory(world.objects);
    this.signage?.dispose();
    this.signage = undefined;
    this.signs = world.signs;
    this.grid = world.grid;
    this.center = world.center;
    const [lon, lat] = world.center;
    const anchor: Coord =
      Math.abs(lon - campus[0]) < 0.42 && Math.abs(lat - campus[1]) < 0.42
        ? campus
        : [Math.round(lon), Math.round(lat)];
    this.roadPhase.value.fromArray(frame(anchor).toLocal(world.center));
    this.pavementBoxes.length = 0;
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
    this.scanner.setWorld(world.colliders);
    this.ortho.setWindow(world.center, world.radius);
    this.observed.setWindow(world.center, world.radius);
    this.focusX = ego?.x ?? 0;
    this.focusZ = ego?.z ?? 0;
    this.trafficEgo = ego;
    this.observedCount = 0;
    if (shift && this.traffic) {
      this.traffic.streamWorld(
        world,
        this.population,
        this.populationHour,
        ego,
      );
    } else {
      this.traffic?.dispose();
      this.traffic = new AmbientTraffic(world);
      this.updatePopulation();
      this.scene.add(this.traffic.group);
    }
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
    this.tripoStreet.setWindow(this.landscape, world.tripo);
    const focus = shift ? this.camera.position : undefined;
    const ranked = world.meshes.map((mesh) => ({
      mesh,
      rank: uploadRank(
        mesh.kind,
        mesh.bounds[0] - (focus?.x ?? 0),
        mesh.bounds[2] - (focus?.z ?? 0),
        mesh.bounds[3],
      ),
    }));
    ranked.sort((a, b) => b.rank - a.rank);
    this.pendingMeshes = ranked.map(({ mesh }) => mesh);
    // Keep the previous scene in view until the pavement and nearby streetscape
    // have both been mounted. More distant detail can finish after the swap.
    this.handoffRemaining = ranked.findIndex(({ rank }) => rank < 150);
    if (this.handoffRemaining < 0)
      this.handoffRemaining = this.pendingMeshes.length;
    this.treeLayer = new TreeLayer(
      world.trees,
      (x, z) => surfaceAt(world.grid, x, z),
      frame(world.center).toGeo,
    );
    this.configureTrees();
    this.treeLayer.traverse((child) => child.layers.enable(reflectionLayer));
    this.landscape.add(this.treeLayer);
    this.setEnvironment(this.environment);
    this.setLayers(this.layers);
  }

  get preparedReady() {
    return this.preload === null || this.preload === "ready";
  }

  prepareDownloadedScene() {
    const landscape = this.landscape;
    if (this.renderer.extensions.has("WEBGL_multi_draw"))
      this.streetBatches = planStreetBatches(this.pendingMeshes);
    this.preload = "assets";
    this.size(true);
    void Promise.allSettled([
      this.tripoStreet.preload(),
      this.traffic?.preloadAssets(),
    ]).then(() => {
      if (!this.closed && this.landscape === landscape) this.preload = "upload";
    });
  }

  private uploadDownloadedScene() {
    const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });
    const previous = this.renderer.getRenderTarget();
    const objects: [THREE.Object3D, boolean, boolean][] = [];
    const include = (object: THREE.Object3D) => {
      objects.push([object, object.visible, object.frustumCulled]);
      object.visible = true;
      object.frustumCulled = false;
    };
    this.landscape.traverse(include);
    this.traffic?.group.traverse(include);
    const shadowUpdate = this.renderer.shadowMap.needsUpdate;
    const shadowAutomatic = this.renderer.shadowMap.autoUpdate;
    try {
      this.renderer.shadowMap.needsUpdate = false;
      this.renderer.shadowMap.autoUpdate = false;
      // The upload target uses linear output. Compile the screen's distinct
      // tone-mapped variants too, including models outside the starting view.
      this.renderer.compile(this.scene, this.camera);
      this.renderer.setRenderTarget(target);
      this.renderer.render(this.scene, this.camera);
      this.renderer.getContext().finish();
      this.tripoStreet.finishUpload();
      this.preload = "ready";
    } finally {
      this.renderer.setRenderTarget(previous);
      this.renderer.shadowMap.needsUpdate = shadowUpdate;
      this.renderer.shadowMap.autoUpdate = shadowAutomatic;
      target.dispose();
      for (const [object, visible, culled] of objects) {
        object.visible = visible;
        object.frustumCulled = culled;
      }
    }
  }

  // Small online windows encounter both assets mid-turn on State Street.
  // Prepare them during route planning, only for routes entering central campus.
  prepareRouteMaterials(points: readonly Coord[]) {
    if (
      this.campusWarmup !== "cold" ||
      !this.hardwareShadows ||
      this.graphics === "Low" ||
      !points.some(
        ([lon, lat]) =>
          Math.abs(lon - campus[0]) < 0.006 &&
          Math.abs(lat - campus[1]) < 0.005,
      )
    )
      return;
    this.campusWarmup = "pending";
    this.surface("landmark-photo");
    this.groundFinish.brickPaving();
    if (!this.texturesLoading) this.warmCampus();
  }

  private warmCampus() {
    this.campusWarmup = "done";
    if (this.closed || !this.landmarkPhoto || this.graphics === "Low") return;
    const materials = [this.landmarkPhoto, this.groundFinish.brickPaving()];
    for (const { map, normalMap } of materials) {
      if (map) this.renderer.initTexture(map);
      if (normalMap) this.renderer.initTexture(normalMap);
    }
    // Use the scene's lights and fog without adding a visible mesh or
    // compiling every actor and landscape batch again.
    const preview = new THREE.Mesh(new THREE.BufferGeometry(), materials);
    preview.receiveShadow = true;
    // Three r187 accepts a target scene. The shared r134 declarations
    // only list the two-argument overload.
    const renderer: {
      compile(object: THREE.Object3D, camera: THREE.Camera, target: THREE.Scene): void;
    } = this.renderer;
    renderer.compile(preview, this.camera, this.scene);
    preview.geometry.dispose();
  }

  private async loadLandmarkTexture(material: THREE.MeshStandardMaterial) {
    this.landmarkRequest?.abort();
    const request = new AbortController();
    this.landmarkRequest = request;
    const url = "/realworld/capture/campus-facades.webp";
    const apply = (texture: THREE.Texture, bitmap?: ImageBitmap) => {
      if (request.signal.aborted) {
        texture.dispose();
        bitmap?.close();
        return;
      }
      this.landmarkTexture?.dispose();
      this.landmarkBitmap?.close();
      this.landmarkTexture = texture;
      this.landmarkBitmap = bitmap;
      Object.assign(texture, { colorSpace: "srgb" });
      texture.needsUpdate = true;
      material.map = texture;
      material.color.set("#ffffff");
      material.needsUpdate = true;
      this.redrawWhenIdle();
    };
    if (this.graphics === "Low" && typeof createImageBitmap === "function") {
      try {
        const response = await fetch(url, { signal: request.signal });
        if (!response.ok) throw Error("Landmark atlas unavailable");
        // Decode the atlas ahead of its first draw and upload a quarter of
        // the original pixels in the Performance profile.
        const bitmap = await createImageBitmap(await response.blob(), {
          imageOrientation: "flipY",
          premultiplyAlpha: "none",
          colorSpaceConversion: "none",
          resizeWidth: 1024,
          resizeHeight: 1024,
          resizeQuality: "high",
        });
        const texture = new THREE.Texture();
        texture.image = bitmap;
        texture.flipY = false;
        apply(texture, bitmap);
        return;
      } catch {
        if (request.signal.aborted) return;
      }
    }
    new THREE.TextureLoader(this.textureManager).load(url, (texture) =>
      apply(texture),
    );
  }

  private surface(kind: string): THREE.Material {
    if (kind === "marking") return this.laneMarking;
    const finish =
      this.usesStreetMaterials() && this.details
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
        void this.loadLandmarkTexture(this.landmarkPhoto);
      }
      return this.landmarkPhoto;
    }
    if (kind === "brick-paving") return this.groundFinish.brickPaving();
    const paving = this.paving.get(kind);
    if (paving) return paving;
    switch (kind) {
      case "walls-house":
      case "walls-civic":
      case "walls-munger":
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
    const reality = realityProfile(this.graphics);
    const texturedDistance =
      reality || (enhancedAssetsEnabled && this.graphics !== "Low");
    this.treeLayer?.configure(
      this.foliageReady ? this.foliageAtlas : null,
      reality
        ? (x, z) => this.capture.surveyShape(x, z)
        : undefined,
      texturedDistance,
    );
  }

  private usesStreetMaterials() {
    return realityProfile(this.graphics) ||
      (enhancedAssetsEnabled && this.graphics !== "Low");
  }

  private refreshReality() {
    if (this.closed) return;
    const enabled = this.usesStreetMaterials();
    const sky = enabled ? (this.reality?.sky ?? null) : null;
    this.scene.environment = sky;
    this.atmosphere.setRealitySky(sky);
    this.renderer.toneMapping = enabled
      ? THREE.ACESFilmicToneMapping
      : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = enabled ? 1.02 : 1;
    if (this.center) this.reality?.anchor(...this.center);
    this.configureTrees();
    this.setEnvironment(this.environment);
    this.redrawWhenIdle();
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
  }

  /** Tighten the near plane with altitude so roads and ground do not fight in the depth buffer. */
  private fitClip() {
    if (!this.grid) return;
    const ground = surfaceAt(
      this.grid,
      this.camera.position.x,
      this.camera.position.z,
    );
    const clearance = Math.abs(this.camera.position.y - ground);
    // Keep a stable near plane at normal driving heights. At 100 m, 0.6 m
    // gives five times the depth precision of the low orbit minimum.
    const street = THREE.MathUtils.clamp(clearance * 0.45, 0.12, 0.6);
    const near = THREE.MathUtils.clamp(clearance * 0.02, street, 6);
    if (Math.abs(this.camera.near - near) <= 0.004) return;
    // Immediately restore close visibility on a cut from overhead to driver.
    this.camera.near = Math.min(
      near,
      this.camera.near + (near - this.camera.near) * 0.35,
    );
    this.camera.updateProjectionMatrix();
  }

  private finishHandoff() {
    if (!this.retiring) return;
    this.releaseLandscape(this.retiring);
    this.retiring = undefined;
    this.landscape.visible = true;
    this.renderer.shadowMap.needsUpdate = true;
  }

  private uploadMeshes(budgetMs = 3, limit = 24) {
    const start = performance.now();
    for (let i = 0; i < limit && this.pendingMeshes.length; i++) {
      if (i > 0 && performance.now() - start > budgetMs) break;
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
      if (entry.kind.startsWith("walls")) {
        const layout = fitFacades(entry, this.facadeStyles, this.relief.add);
        geometry.setAttribute("facadeLayout", new THREE.BufferAttribute(layout, 4));
      }
      if (entry.depth.length)
        geometry.setAttribute(
          "buildingDepth",
          new THREE.BufferAttribute(entry.depth, 1),
        );
      geometry.setAttribute(
        "normal",
        new THREE.BufferAttribute(entry.normals, 3),
      );
      if (entry.indices)
        geometry.setIndex(new THREE.BufferAttribute(entry.indices, 1));
      const [x, y, z, radius] = entry.bounds;
      geometry.boundingSphere = new THREE.Sphere(
        new THREE.Vector3(x, y, z),
        radius,
      );
      const material = this.surface(entry.kind);
      const plan = this.streetBatches?.get(entry);
      const fixture = plan && plan.count > 1
        ? addStreetFixture(plan, geometry, material)
        : undefined;
      const mesh = fixture?.batch ?? new THREE.Mesh(geometry, material);
      if (fixture && entry.detailKey)
        this.tripoStreet.registerFallback(entry.detailKey, fixture);
      if (mesh.parent) continue;
      if (
        entry.kind.startsWith("walls") ||
        entry.kind === "roofs" ||
        entry.kind === "facade-trim"
      )
        mesh.layers.enable(reflectionLayer);
      // The window parent owns the only transform, including during a swap.
      mesh.matrixAutoUpdate = false;
      mesh.name = entry.kind;
      if (entry.kind === "marking") mesh.renderOrder = 1;
      mesh.castShadow =
        enhancedAssetsEnabled &&
        (entry.kind.startsWith("walls") || entry.kind === "roofs");
      mesh.receiveShadow = true;
      this.setVisible(mesh);
      if (entry.detailKey && !fixture)
        this.tripoStreet.registerFallback(entry.detailKey, mesh);
      // Thin street batches have loose bounding spheres, especially behind
      // the camera. Only test untransformed, non-casting ground here.
      if (
        !fixture &&
        !entry.detailKey &&
        /^(road|road-concrete|concrete|marking|pavers|path|park|terrain|lawn|gravel|brick-paving)$/.test(
          entry.kind,
        )
      ) {
        geometry.computeBoundingBox();
        geometry.boundingBox!.expandByScalar(0.05);
        this.pavementBoxes.push(mesh as THREE.Mesh);
      }
      this.landscape.add(mesh);
      if (performance.now() - start > budgetMs) break;
    }
    if (!this.pendingMeshes.length) {
      this.streetBatches = undefined;
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  get solarHeight() {
    return this.atmosphere.solarHeight;
  }

  get generatedStreetInstances() {
    return this.tripoStreet.visibleInstances;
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
      environmentIntensity: this.usesStreetMaterials()
        ? 0.035 +
          (1 - (this.reality?.night.value ?? 0)) *
            (options.weather === "clear" ? 0.55 : 0.36)
        : 1,
    });
    this.atmosphere.set(options, this.fog, this.range);
    this.renderer.shadowMap.needsUpdate = true;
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
      this.trafficEgo,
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

  get signalSeconds() { return this.traffic?.signalSeconds ?? this.elapsed; }
  private hazards: readonly MobileActor[] = [];
  private bodies: MobileObstacle[] = [];

  /** External scenario objects are already in local metres. No inference. */
  setHazards(actors: readonly MobileActor[]) {
    this.hazards = actors;
    this.bodies = actors.map(a => {
      const [length, width] = dimensions(a);
      return { x: a.x, z: a.z, deck: a.edge.deck, stationary: !a.speed, speed: a.speed,
        yaw: a.yaw + (width > length ? Math.PI / 2 : 0),
        radius: Math.min(width, length) / 2, halfSegment: Math.abs(length - width) / 2 };
    });
  }

  get trafficActors(): readonly MobileActor[] {
    const live = this.traffic?.actors ?? [];
    return this.hazards.length ? [...live, ...this.hazards] : live;
  }

  stepTraffic(dt: number, ego?: MobileObstacle) {
    this.elapsed += dt;
    this.trafficEgo = ego;
    this.traffic?.step(dt, ego, grip(this.environment.weather), this.bodies);
  }

  placeTrafficEgo(ego: MobileObstacle) {
    this.trafficEgo = ego;
    this.traffic?.clearPlacement(ego);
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

  reserveRoute(chunks: XY[][], vehicle: PlayerProfile) {
    if (this.traffic?.reservePlayback(chunks, vehicle)) this.updatePopulation();
  }

  positionVehicleContact(ground: number, p: PlayerProfile) {
    this.contact.visible = this.vehicle.visible;
    if (!this.contact.visible) return;
    this.contact.position.set(
      this.vehicle.position.x,
      ground + 0.18,
      this.vehicle.position.z,
    );
    this.contact.quaternion.copy(this.vehicle.quaternion);
    this.contact.scale.set(p.width * 1.35, 1, p.bodyLength * 1.23);
    this.contact.count = 1;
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

  animateWheels(steering: number, travel: number) {
    if (!this.vehicle.visible || this.playerModel.status === "ready") return;
    for (const joint of this.wheelSteering) joint.rotation.z = -steering;
    for (const wheel of this.wheelSpin) wheel.rotation.x = -travel / wheelRadius;
  }

  setRenderingFrames(active: boolean) {
    this.renderingFrames = active;
    this.lastDraw = 0;
  }

  private redrawWhenIdle() {
    if (!this.renderingFrames && !document.hidden) this.draw();
  }

  draw(interpolation = 1) {
    if (this.closed) return;
    if (this.resizePending) {
      this.resizePending = false;
      this.size();
    }
    if (this.observed.hasFixes && Date.now() - this.observedSampleTime > 125)
      this.applyObserved();
    if (this.pendingMeshes.length) {
      if (this.preparedReady) this.uploadMeshes();
      else this.uploadMeshes(9, 96);
    }
    else this.skyline.advance();
    if (this.retiring && this.pendingMeshes.length <= this.handoffRemaining)
      this.finishHandoff();
    this.capture.updateCamera(this.camera.position);
    this.treeLayer?.animate(this.elapsed);
    this.relief.update(this.camera.position.x, this.camera.position.z);
    const relief = this.frame.relief();
    this.tripoStreet.update(
      this.camera.position.x,
      this.camera.position.z,
      this.graphics === "Low" || relief < 0.9,
      this.layers,
    );
    this.treeLayer?.update(
      this.camera,
      quality[this.graphics].treeDetail * relief * relief,
      this.fog.far,
      performance.now(),
    );
    this.fitClip();
    if (this.traffic) {
      this.camera.updateMatrixWorld();
      this.trafficFrustum.setFromProjectionMatrix(
        this.viewProjection.multiplyMatrices(
          this.camera.projectionMatrix,
          this.camera.matrixWorldInverse,
        ),
      );
      this.traffic.refresh(
        interpolation,
        this.camera.position.x,
        this.camera.position.z,
        this.camera.position.y,
        this.graphics === "Low" || relief < 0.95,
        this.trafficFrustum,
      );
    }
    this.scanner.draw(
      this.environment.perception,
      this.vehicle.position,
      1.4,
      performance.now(),
    );
    this.atmosphere.follow(this.camera, this.elapsed);
    this.precipitation.update(this.camera, this.elapsed);
    if (this.environment.perception) {
      this.perception.begin();
      for (const actor of [this.vehicle, this.lead]) {
        if (actor?.visible) {
          this.perception.actor(
            "vehicle",
            actor.position.x,
            actor.position.y,
            actor.position.z,
            actor.rotation.y,
            0,
          );
        }
      }
      this.traffic?.forEachActor(this.perception.actor);
      for (const h of this.hazards)
        this.perception.actor("vehicle", h.x, h.elevation ?? this.vehicle.position.y + h.edge.deck, h.z,
          -h.yaw, h.speed ?? 0, dimensions(h));
      this.perception.end();
    }
    const now = performance.now();
    const delta = now - this.lastDraw;
    this.lastDraw = now;
    if (this.preparedReady && delta > 4 && delta < 220 && this.frame.update(delta / 1000))
      this.size();
    // Resizing WebGL clears its drawing buffer. Present only after the final size is set.
    this.lighting.update(
      this.camera.position,
      this.environment.hour,
      realityProfile(this.graphics) && this.layers.furniture,
      this.atmosphere.solarHeight,
    );
    if (this.reality && this.grid) {
      this.reality.rearStrength.value = this.environment.weather === "rain" && this.details
        ? this.playerModel.sampleTailLights(this.reality.rearLights.value)
        : 0;
      this.reality.reflection.update(
        this.renderer,
        this.scene,
        this.camera,
        surfaceAt(this.grid, this.camera.position.x, this.camera.position.z) +
          roadLift,
        realityProfile(this.graphics) &&
          this.details &&
          this.environment.weather === "rain" &&
          this.layers.roads,
      );
    }
    const balanced = this.graphics === "Balanced";
    const shadowInterval = balanced ? 88 : 32;
    // Keep moving actors and wind-driven foliage in sync at a stopped light.
    const refreshShadows =
      !balanced ||
      this.shadowEye.distanceToSquared(this.camera.position) > 0.85 ** 2 ||
      now - this.lastShadowDraw >= 150;
    if (
      this.renderer.shadowMap.enabled &&
      (this.renderer.shadowMap.needsUpdate ||
        (refreshShadows && now - this.lastShadowDraw >= shadowInterval))
    ) {
      this.lastShadowDraw = now;
      this.shadowEye.copy(this.camera.position);
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (
      this.preload === "upload" &&
      !this.pendingMeshes.length &&
      !this.texturesLoading &&
      this.playerModel.status !== "loading"
    )
      this.uploadDownloadedScene();
    // Leave picking, upload warmup, shadow casters and the retiring shifted
    // window alone. Restore layer visibility even on a lost GL context.
    if (this.traffic && this.landscape.visible) {
      for (const mesh of this.pavementBoxes) {
        if (
          mesh.visible &&
          !this.trafficFrustum.intersectsBox(mesh.geometry.boundingBox!)
        ) {
          mesh.visible = false;
          this.culledPavement.push(mesh);
        }
      }
    }
    try {
      this.renderer.render(this.scene, this.camera);
    } finally {
      for (const mesh of this.culledPavement) mesh.visible = true;
      this.culledPavement.length = 0;
    }
  }

  close() {
    this.closed = true;
    this.pavementBoxes.length = 0;
    this.pendingMeshes = [];
    this.resize.disconnect();
    this.relief.dispose();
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
    this.landmarkRequest?.abort();
    this.landmarkTexture?.dispose();
    this.landmarkBitmap?.close();
    this.landmarkPhoto?.dispose();
    this.asphaltColor.dispose();
    this.asphaltNormal.dispose();
    this.foliageAtlas.dispose();
    this.industrial.dispose();
    this.retail.dispose();
    this.water.dispose();
    // The street layer owns its nested group and detaches it before landscape release.
    this.tripoStreet.close();
    this.releaseLandscape(this.landscape);
    if (this.retiring) this.releaseLandscape(this.retiring);
    if (this.experimental) dispose(this.experimental);
    this.playerModel.dispose();
    this.contact.dispose();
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
    this.laneMarking.dispose();
    this.facade.dispose();
    this.urbanFacade.dispose();
    this.stoneWalls.dispose();
    this.stoneFacade.dispose();
    this.renderer.dispose();
  }
}
