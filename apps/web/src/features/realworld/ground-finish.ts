import * as THREE from "three";
import { frame, campus, type Coord } from "./geo";
import { orthoWindow } from "./orthophoto";
import type { Paving } from "./ground-mesh";
import { loadStudioSurface } from "./studio-surface";

// U counts mapped lanes across the carriageway. V enables wear only on strips with mapped lane counts.
export const roadWear = `
  float treadWidth=max(.025,fwidth(mappedLane.x));
  float tread=1.-smoothstep(.055,.15+treadWidth,abs(abs(fract(mappedLane.x)-.5)-.26));
  float wheelTrack=tread*mappedLane.y*(1.-smoothstep(.12,.5,treadWidth));
  diffuseColor.rgb*=1.-.13*wheelTrack;
`;

const fragment = `
  uniform sampler2D groundDetail;
  uniform float detailReady;
  varying vec3 groundPosition;
  uniform vec2 groundPhase;
  // Detail is measured in local metres and stays fixed as the camera moves.
  vec2 groundMeters(){return groundPosition.xz+groundPhase;}
  float surfaceLuma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
  vec3 textureGrain(vec2 p){
    if(detailReady<.5) return vec3(.5);
    vec3 first=texture2D(groundDetail,p*.75).rgb;
    vec3 second=texture2D(groundDetail,vec2(-p.y,p.x)*.4375+vec2(.31,.67)).rgb;
    return first*.72+second*.28;
  }
  // Fade mortar narrower than a pixel to the average grout coverage. Avoid distant moire.
  float joint(vec2 cell, vec2 width){
    vec2 footprint=max(fwidth(cell),vec2(.0001));
    vec2 edge=abs(fract(cell+.5)-.5);
    vec2 lines=1.-smoothstep(width-footprint*.5,width+footprint*.5,edge);
    lines=mix(lines,min(2.*width,vec2(1.)),smoothstep(.2,.8,footprint));
    return max(lines.x,lines.y);
  }
`;

export class GroundFinish {
  private readonly detail = { value: null as THREE.Texture | null };
  private readonly cover = { value: null as THREE.Texture | null };
  private readonly detailReady = { value: 0 };
  private readonly coverReady = { value: 0 };
  private readonly bounds = { value: new THREE.Vector4() };
  private readonly phase = { value: new THREE.Vector2() };
  private readonly atlas: THREE.Texture;
  private coverAsset?: THREE.Texture;
  private brick?: THREE.MeshStandardMaterial;
  private readonly brickTextures: THREE.Texture[] = [];
  private intersects = false;
  private imagery = true;
  private closed = false;

  constructor(
    private redraw: () => void,
    anisotropy: number,
    private readonly loader = new THREE.TextureLoader(),
  ) {
    this.atlas = loadStudioSurface(
      loader,
      "ground-detail.webp",
      (texture) => {
        if (this.closed) return;
        this.detail.value = texture;
        this.detailReady.value = 1;
        this.redraw();
      },
    );
    this.atlas.wrapS = this.atlas.wrapT = THREE.RepeatWrapping;
    this.atlas.anisotropy = Math.min(8, anisotropy);
  }

  setWindow(center: Coord, radius: number) {
    const { sw, ne } = orthoWindow(center);
    this.bounds.value.set(
      sw[0],
      sw[1],
      1 / (ne[0] - sw[0]),
      1 / (ne[1] - sw[1]),
    );
    this.intersects =
      sw[0] < radius && ne[0] > -radius && sw[1] > -radius && ne[1] < radius;
    // Local tangent metres retain precision and keep material coordinates stable through streaming.
    const anchor: Coord = this.intersects
      ? campus
      : [Math.round(center[0]), Math.round(center[1])];
    this.phase.value.fromArray(frame(anchor).toLocal(center));
    this.setImagery(this.imagery);
  }

  setImagery(enabled: boolean) {
    this.imagery = enabled;
    this.coverReady.value =
      this.intersects && enabled && this.cover.value ? 1 : 0;
    if (this.coverAsset || !this.intersects || !enabled) return;
    this.coverAsset = this.loader.load(
      "/realworld/ground-cover.webp",
      (texture) => {
        if (this.closed) return;
        texture.format = THREE.RedFormat;
        this.cover.value = texture;
        this.setImagery(this.imagery);
        this.redraw();
      },
      undefined,
      () => {
        this.coverAsset?.dispose();
        this.coverAsset = undefined;
      },
    );
  }

  brickPaving() {
    if (this.brick) return this.brick;
    const material = new THREE.MeshStandardMaterial({
      color: "#875f50",
      roughness: 0.92,
      side: THREE.DoubleSide,
    });
    this.brick = material;
    material.normalScale.setScalar(0.62);
    material.onBeforeCompile = (s) => {
      s.uniforms.groundPhase = this.phase;
      s.vertexShader =
        "uniform vec2 groundPhase;\n" +
        s.vertexShader.replace(
          "#include <uv_vertex>",
          `
        #include <uv_vertex>
        vec2 p=mat2(.985,.172,-.172,.985)*((modelMatrix*vec4(position,1.)).xz+groundPhase)/1.87;
        #ifdef USE_MAP
          vMapUv=p;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv=p;
        #endif`,
        );
    };
    for (const [field, name] of [
      ["map", "brick-pavers.webp"],
      ["normalMap", "brick-pavers-normal.webp"],
    ] as const) {
      const result = this.loader.load(
        "/realworld/" + name,
        (texture) => {
          if (this.closed) return;
          material[field] = texture;
          if (field === "map") material.color.setRGB(1.15, 0.96, 0.9);
          material.needsUpdate = true;
          this.redraw();
        },
      );
      if (field === "map") Object.assign(result, { colorSpace: "srgb" });
      result.wrapS = result.wrapT = THREE.RepeatWrapping;
      result.anisotropy = this.atlas.anisotropy;
      this.brickTextures.push(result);
    }
    return material;
  }

  attach(
    material: THREE.Material,
    kind: "terrain" | "lawn" | Exclude<Paving, "brick-paving">,
  ) {
    const previous = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + "-ground-finish-" + kind;
    material.onBeforeCompile = (s, renderer) => {
      previous(s, renderer);
      Object.assign(s.uniforms, {
        groundDetail: this.detail,
        detailReady: this.detailReady,
        groundCover: this.cover,
        coverReady: this.coverReady,
        coverBounds: this.bounds,
        groundPhase: this.phase,
      });
      s.vertexShader =
        "varying vec3 groundPosition;\n" +
        s.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\ngroundPosition=(modelMatrix*vec4(position,1.)).xyz;",
        );
      const ground = kind === "terrain" || kind === "lawn";
      const body = ground
        ? `
        float mixNear=1.-smoothstep(42.,175.,distance(cameraPosition,groundPosition));
        if(mixNear>.001){
          vec2 p=groundMeters();
          vec3 grain=textureGrain(p);
          float brightness=surfaceLuma(diffuseColor.rgb);
          float green=diffuseColor.g-.5*(diffuseColor.r+diffuseColor.b);
          float plant=${
            kind === "lawn"
              ? "1."
              : `smoothstep(-.012,.028,green);
          if(coverReady>.5){
            vec2 uv=(groundPosition.xz-coverBounds.xy)*coverBounds.zw;
            vec2 edge=min(uv,1.-uv);
            float inside=smoothstep(0.,.002,min(edge.x,edge.y));
            plant=mix(plant,texture2D(groundCover,uv).r,inside);
          }`
          };
          // Airborne colors include car roofs, crowns and cast shadows. Use their low-frequency
          // brightness gently at eye level, then restore the actual orthophoto as the view rises.
          float blade=grain.r-.5;
          float patches=detailReady>.5?texture2D(groundDetail,p*.023+vec2(.35,.14)).g-.5:0.;
          vec3 sod=mix(vec3(.043,.058,.028),vec3(.115,.137,.067),grain.r);
          sod*=1.+blade*.62+patches*.94;
          sod+=vec3(.021,.013,.003)*smoothstep(.018,.079,patches);
          vec3 mineral=vec3(.184,.169,.147)*(.74+.54*grain.g);
          vec3 local=mix(mineral,sod,smoothstep(.12,.88,plant));
          float tone=.81+.33*smoothstep(.025,.43,brightness);
          diffuseColor.rgb=mix(diffuseColor.rgb,local*tone,mixNear);
        }`
        : this.pavement(kind);
      s.fragmentShader =
        fragment +
        "uniform sampler2D groundCover; uniform float coverReady; uniform vec4 coverBounds;\n" +
        s.fragmentShader.replace(
          "#include <alphatest_fragment>",
          "#include <alphatest_fragment>\n" + body,
        );
    };
  }

  private pavement(kind: Exclude<Paving, "brick-paving">) {
    if (kind === "gravel")
      return `
      vec3 grain=textureGrain(groundMeters());
      diffuseColor.rgb=vec3(.150,.123,.089)*(.62+.83*grain.b+.18*grain.r);`;
    return `
      vec2 p=groundMeters();
      vec3 grain=textureGrain(p);
      // Uniform pattern represents a material finish. Individual joints are illustrative.
      vec2 oriented=mat2(.985,.172,-.172,.985)*p;
      vec2 cell=oriented/vec2(${kind === "concrete" ? "1.56,1.72" : ".295,.15"});
      ${kind === "concrete" ? "" : "cell.x+=.5*mod(floor(cell.y),2.);"}
      float seam=joint(cell,vec2(${kind === "concrete" ? ".0025,.0025" : ".013,.025"}));
      vec2 index=floor(cell);
      float variation=fract(sin(dot(mod(index,256.),vec2(12.7,37.1)))*4375.1);
      variation=mix(variation,.5,smoothstep(.22,1.1,max(fwidth(cell.x),fwidth(cell.y))));
      vec3 face=${kind === "pavers" ? "mix(vec3(.145,.126,.101),vec3(.232,.209,.177),variation)" : "vec3(.265,.253,.233)*(.97+.06*variation)"};
      face*=.72+.57*grain.g;
      diffuseColor.rgb=mix(face,vec3(.104,.096,.081),seam*.78);
    `;
  }

  dispose() {
    this.closed = true;
    this.atlas.dispose();
    this.coverAsset?.dispose();
    this.brick?.dispose();
    for (const texture of this.brickTextures) texture.dispose();
  }
}
