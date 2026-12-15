import {
  aerialTone,
  aerialSample,
  rasterProjection,
  rasterUV,
} from "./raster-projection";
import * as THREE from "three";
import {
  canopyBounds,
  captureBounds,
  captureCoverage,
  captureWindow,
} from "./capture-coverage";
import type { Coord } from "./geo";
import type { Collider } from "./geometry";
import type { CanopyResult } from "./canopy-survey.worker";

type Tree = [number, number, number];
const anchorKey = (x: number, z: number) =>
  Math.round(x * 100) + "/" + Math.round(z * 100);

type LoadState = "idle" | "loading" | "ready" | "unavailable";
export type CaptureDiagnostics = {
  coverage: ReturnType<typeof captureCoverage>;
  imagery: LoadState;
  slope: LoadState;
  canopy: LoadState;
  trees: number;
  points: number;
};

export class RealityCapture {
  readonly canopy = new THREE.Group();
  private readonly foliage = new THREE.PointsMaterial({
    size: 0.72,
    vertexColors: true,
    sizeAttenuation: true,
    fog: true,
  });
  private readonly returns = new THREE.Points(
    new THREE.BufferGeometry(),
    this.foliage,
  );
  private worker?: Worker;
  private generation = 0;
  private center?: Coord;
  private radius = 0;
  private enabled = false;
  private closed = false;
  private surveyed = new Map<string, { height: number; diameter: number }>();
  private mapped: Tree[] = [];
  private floor?: (x: number, z: number) => number;
  private buildings: Collider[] = [];
  private readonly u = { value: new THREE.Vector3() };
  private readonly v = { value: new THREE.Vector4() };
  private readonly imageArea = new THREE.Box2();
  private readonly eye = new THREE.Vector2();
  private survey = false;
  private nearby = false;
  private photoReadyAt = 0;
  private readonly amount = { value: 0 };
  private readonly normalAmount = { value: 0 };
  private readonly photo = { value: null as THREE.Texture | null };
  private readonly normals = { value: null as THREE.Texture | null };
  private readonly retries = { imagery: 0, slope: 0 };
  private state: { imagery: LoadState; slope: LoadState; canopy: LoadState } = {
    imagery: "idle",
    slope: "idle",
    canopy: "idle",
  };
  constructor(
    private readonly redraw: () => void,
    private readonly invalidateTrees: () => void = () => {},
  ) {
    this.canopy.name = "Historical LiDAR canopy";
    this.canopy.add(this.returns);
    this.returns.visible = false;
    // A cluster of small leaves rides each observed return. At street distances
    // the measured crown envelope and photographic tree slices supply detail.
    this.foliage.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <project_vertex>",
          `
        #include <project_vertex>
        float surveyDepth = -mvPosition.z;`,
        )
        .replace(
          "#include <logdepthbuf_vertex>",
          `
        gl_PointSize *= smoothstep(18.,70.,surveyDepth);
        if(surveyDepth<18.) gl_Position=vec4(2.,2.,2.,1.);
        #include <logdepthbuf_vertex>`,
        );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <alphatest_fragment>",
        `
        #include <alphatest_fragment>
        vec2 q=gl_PointCoord.xy*2.-1.;
        vec2 leaf=q;leaf.x+=.45*(q.y-.1);
        vec2 second=q-vec2(-.32,.36);second.x-=.45*second.y;
        vec2 third=q-vec2(.3,-.35);third.x-=.5*third.y;
        if(min(min(length(leaf*vec2(6.,2.)),length(second*vec2(6.,2.5))),length(third*vec2(6.,2.7)))>1.)discard;`,
      );
    };
  }
  attachGround(material: THREE.Material) {
    this.attach(material, false);
  }
  attachRoof(material: THREE.Material) {
    this.attach(material, true);
  }
  private attach(material: THREE.Material, roof: boolean) {
    const previous = material.onBeforeCompile.bind(material);
    const previousKey = material.customProgramCacheKey();
    material.customProgramCacheKey = () =>
      previousKey + "/capture-" + (roof ? "roof" : "ground");
    material.onBeforeCompile = (shader, renderer) => {
      previous(shader, renderer);
      Object.assign(shader.uniforms, {
        captureImage: this.photo,
        captureNormals: this.normals,
        captureU: this.u,
        captureV: this.v,
        captureAmount: this.amount,
        captureNormalAmount: this.normalAmount,
      });
      shader.vertexShader =
        "varying vec2 captureXZ;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\ncaptureXZ=(modelMatrix*vec4(position,1.)).xz;",
        );
      // Project from world coordinates at the end of the base material's
      // color stage, after its original maps and low-resolution orthophoto.
      shader.fragmentShader =
        aerialTone +
        `varying vec2 captureXZ; uniform vec3 captureU; uniform vec4 captureV;
      uniform sampler2D captureImage; uniform sampler2D captureNormals;
      uniform float captureAmount; uniform float captureNormalAmount;
      vec2 surveyUv(){return ${rasterUV("captureXZ", "capture")};}
      float surveyEdge(vec2 uv){ vec2 margin=min(uv,1.-uv);return smoothstep(0.,.014,min(margin.x,margin.y));}
      ` +
        shader.fragmentShader.replace(
          "#include <alphamap_fragment>",
          `
      #include <alphamap_fragment>
      if(captureAmount>.0){
        vec2 suv=surveyUv();float weight=surveyEdge(suv);
        if(weight>.0)diffuseColor.rgb=mix(diffuseColor.rgb,${aerialSample("captureImage", "suv")},weight*captureAmount*${roof ? ".94" : ".97"});
      }`,
        );
      if (roof)
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <normal_fragment_maps>",
          `
      #include <normal_fragment_maps>
      if(captureNormalAmount>.0){
        vec2 suv=surveyUv();vec3 slope=texture2D(captureNormals,suv).rgb;
        vec2 gradient=(slope.rg-.5)*3.;
        vec3 surveyNormal=normalize(mat3(viewMatrix)*vec3(gradient.x,1.,gradient.y));
        normal=normalize(mix(normal,surveyNormal,surveyEdge(suv)*slope.b*captureNormalAmount*.75));
      }`,
        );
    };
  }
  setWindow(center: Coord, radius: number) {
    const wasOutside =
      !this.center || captureCoverage(this.center, this.radius) === "outside";
    if (wasOutside) this.allowRetry();
    this.center = center;
    this.radius = radius;
    this.mapped = [];
    this.buildings = [];
    this.floor = undefined;
    this.clearCanopy();
    const w = captureWindow(center, captureBounds);
    this.imageArea.min.set(w.x, w.z);
    this.imageArea.max.set(w.x + w.width, w.z + w.depth);
    const projection = rasterProjection(center, captureBounds);
    this.u.value.fromArray(projection.u);
    this.v.value.fromArray(projection.v);
    this.nearby = false;
    this.updateSurface();
  }
  // One shared, bounded detail tile for terrain and roofs. Keep the texture
  // across streamed windows and profile changes. The wider crop fills misses.
  updateCamera(position: THREE.Vector3) {
    if (!this.enabled || !this.center) return;
    if (
      !this.nearby &&
      this.imageArea.distanceToPoint(this.eye.set(position.x, position.z)) < 650
    ) {
      this.nearby = true;
      this.updateSurface();
    }
    if (this.photo.value && this.amount.value < 1 && this.nearby)
      this.amount.value = Math.min(
        1,
        (performance.now() - this.photoReadyAt) / 420,
      );
  }
  setEnabled(enabled: boolean, survey = true) {
    if (this.enabled === enabled && this.survey === survey) return;
    this.survey = survey;
    if (enabled) this.allowRetry();
    this.enabled = enabled;
    this.updateSurface();
    if (enabled && survey) this.buildCanopy();
    else this.clearCanopy();
  }
  private allowRetry() {
    for (const key of ["imagery", "slope"] as const) {
      if (this.state[key] !== "unavailable") continue;
      this.state[key] = "idle";
      this.retries[key]++;
    }
  }
  private updateSurface() {
    const active =
      this.enabled &&
      !!this.center &&
      captureCoverage(this.center, this.radius) !== "outside";
    this.amount.value =
      active && this.photo.value
        ? Math.min(1, (performance.now() - this.photoReadyAt) / 420)
        : 0;
    this.normalAmount.value =
      active && this.survey && this.normals.value ? 1 : 0;
    if (!active || (!this.nearby && !this.survey)) return;
    const loader = new THREE.TextureLoader();
    for (const [name, slot, key] of [
      ["naip-2024.webp", this.photo, "imagery"],
      ["roof-slope.png", this.normals, "slope"],
    ] as const) {
      if (this.state[key] !== "idle" || (key === "slope" && !this.survey))
        continue;
      this.state[key] = "loading";
      const retry = this.retries[key];
      const texture = loader.load(
        "/realworld/capture/" + name + (retry ? `?retry=${retry}` : ""),
        (loaded) => {
          if (this.closed) {
            loaded.dispose();
            return;
          }
          this.state[key] = "ready";
          slot.value = loaded;
          if (slot === this.photo) this.photoReadyAt = performance.now();
          this.updateSurface();
          this.redraw();
        },
        undefined,
        () => {
          this.state[key] = "unavailable";
          texture.dispose();
          if (!this.closed) this.redraw();
        },
      );
      if (slot === this.photo) Object.assign(texture, { colorSpace: "srgb" });
      texture.anisotropy = slot === this.photo ? 8 : 4;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
    }
  }
  setTrees(
    mapped: Tree[],
    floor: (x: number, z: number) => number,
    buildings: Collider[] = [],
  ) {
    this.mapped = mapped;
    this.floor = floor;
    this.buildings = buildings;
    this.buildCanopy();
  }
  setLighting(factor: number) {
    this.foliage.color.setScalar(Math.min(1.4, Math.max(0.045, factor)));
  }
  private clearCanopy() {
    this.generation++;
    this.returns.visible = false;
    this.state.canopy = "idle";
    this.surveyed.clear();
    this.invalidateTrees();
  }
  private buildCanopy() {
    if (
      !this.center ||
      !this.enabled ||
      !this.survey ||
      !this.floor ||
      captureCoverage(this.center, this.radius, canopyBounds) === "outside"
    )
      return;
    const window = captureWindow(this.center, canopyBounds);
    const trees: [number, number, number, number][] = [];
    for (const [x, z, h] of this.mapped) {
      if (
        x >= window.x - 7 &&
        x <= window.x + window.width + 7 &&
        z >= window.z - 7 &&
        z <= window.z + window.depth + 7
      )
        trees.push([x, z, h, this.floor(x, z)]);
    }
    if (!trees.length) {
      this.state.canopy = "ready";
      return;
    }
    this.state.canopy = "loading";
    if (!this.worker)
      this.worker = new Worker(
        new URL("./canopy-survey.worker.ts", import.meta.url),
        { type: "module" },
      );
    this.worker.onerror = () => {
      this.worker?.terminate();
      this.worker = undefined;
      this.state.canopy = "unavailable";
    };
    const id = ++this.generation;
    this.worker.onmessage = (event: MessageEvent<CanopyResult>) => {
      const { mesh } = event.data;
      if (event.data.id !== this.generation || this.closed) return;
      if (!mesh) {
        this.state.canopy = "unavailable";
        return;
      }
      this.state.canopy = "ready";
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(mesh.positions, 3),
      );
      geometry.setAttribute(
        "color",
        new THREE.BufferAttribute(mesh.colors, 3, true),
      );
      geometry.computeBoundingSphere();
      this.returns.geometry.dispose();
      this.returns.geometry = geometry;
      this.returns.visible = !!mesh.positions.length;
      this.surveyed = new Map(
        Array.from(mesh.anchors, (i, n) => [
          anchorKey(trees[i][0], trees[i][1]),
          {
            height: mesh.dimensions[2 * n],
            diameter: mesh.dimensions[2 * n + 1],
          },
        ]),
      );
      this.invalidateTrees();
      this.redraw();
    };
    // Only geometry that could exclude a return in the survey crop is copied.
    const buildings = this.buildings.filter((shape) => {
      const ring = shape.rings[0];
      return !(
        ring.every((p) => p[0] < window.x) ||
        ring.every((p) => p[0] > window.x + window.width) ||
        ring.every((p) => p[1] < window.z) ||
        ring.every((p) => p[1] > window.z + window.depth)
      );
    });
    this.worker.postMessage({ id, trees, buildings, window });
  }
  hasSurveyTree(x: number, z: number) {
    return this.enabled && this.surveyed.has(anchorKey(x, z));
  }
  surveyShape(x: number, z: number) {
    return this.enabled ? this.surveyed.get(anchorKey(x, z)) : undefined;
  }
  get diagnostics(): CaptureDiagnostics {
    return {
      coverage: this.center
        ? captureCoverage(this.center, this.radius)
        : "outside",
      ...this.state,
      trees: this.surveyed.size,
      points: this.returns.visible
        ? this.returns.geometry.getAttribute("position").count
        : 0,
    };
  }
  get surveyCount() {
    return this.surveyed.size;
  }
  dispose() {
    this.closed = true;
    this.worker?.terminate();
    this.canopy.removeFromParent();
    this.returns.geometry.dispose();
    this.foliage.dispose();
    for (const slot of [this.photo, this.normals]) {
      slot.value?.dispose();
      slot.value = null;
    }
  }
}
