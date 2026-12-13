import * as THREE from "three";
import finishes from "../../../public/realworld/higgsfield/manifest.json";
import { roadWear } from "./ground-finish";
import { PavementReflection } from "./pavement-reflection";
import { daylight, type SceneEnvironment } from "./environment";
import { campus, frame, type Coord } from "./geo";
import { loadStudioSurface } from "./studio-surface";

type Facade =
  | "walls"
  | "walls-house"
  | "walls-civic"
  | "walls-munger"
  | "walls-stone"
  | "walls-urban"
  | "walls-industrial"
  | "walls-retail";
const facades: Facade[] = [
  "walls",
  "walls-house",
  "walls-civic",
  "walls-munger",
  "walls-stone",
  "walls-urban",
  "walls-industrial",
  "walls-retail",
];

type MasonryDetail = { texture: THREE.Texture; ready: { value: number } };

// UV coordinates follow a wall in metres / bay size, independent of the scene origin.
// buildingDepth is the worker's stable per-feature seed and clip-space tie-break.
function facadeMaterial(
  type: Facade,
  surface: THREE.Texture,
  night: { value: number },
  stoneBands?: THREE.Texture,
  detail?: MasonryDetail,
  bandDetail?: MasonryDetail,
) {
  const material = new THREE.MeshStandardMaterial({
    map: surface,
    vertexColors: true,
    roughness: 0.87,
    normalMap: detail?.texture ?? null,
  });
  const munger = type === "walls-munger",
    industrial = type === "walls-industrial",
    house = type === "walls-house",
    civic = type === "walls-civic",
    glass = type === "walls-urban",
    retail = type === "walls-retail",
    stone = type === "walls-stone";
  material.customProgramCacheKey = () =>
    `reality-facade-${type}${detail ? "-pbr" : ""}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.night = night;
    if (stoneBands) shader.uniforms.stoneBands = { value: stoneBands };
    if (detail) shader.uniforms.detailReady = detail.ready;
    if (bandDetail) {
      shader.uniforms.bandDetail = { value: bandDetail.texture };
      shader.uniforms.bandDetailReady = bandDetail.ready;
    }
    shader.vertexShader =
      "attribute float buildingDepth; varying vec2 frontage; varying float identity;\n" +
      shader.vertexShader
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nfrontage=uv; identity=fract(buildingDepth*625000.);",
        )
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\ngl_Position.z+=buildingDepth*gl_Position.w;",
        );
    shader.fragmentShader =
      `
      varying vec2 frontage; varying float identity; uniform float night;
      ${stoneBands ? "uniform sampler2D stoneBands;" : ""}
      ${detail ? "uniform float detailReady;" : ""}
      ${bandDetail ? "uniform sampler2D bandDetail; uniform float bandDetailReady;" : ""}
      float roomHash(vec2 p) {return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453);}
      float rectangle(vec2 p,vec2 bounds,vec2 aa){ vec2 edge=1.-smoothstep(bounds-aa,bounds+aa,abs(p));return edge.x*edge.y; }
    ` +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
      // Material photos are horizontally continuous. Only the glazing layout repeats by bay.
      vec2 grid=frontage*vec2(${glass ? 1.36 : industrial ? 0.68 : retail ? 0.88 : 1.07}, ${industrial ? 0.72 : 1.0});
      grid.x *= mix(.88,1.10,identity);
      float bayFade=smoothstep(.14,.6,max(fwidth(grid.x),fwidth(grid.y)));
      vec2 p=fract(grid)-.5, aa=clamp(fwidth(grid),vec2(.002),vec2(.13));
      float bayId=roomHash(floor(grid)+identity*9.);
      vec2 opening=vec2(${munger ? 0.33 : glass ? 0.46 : retail ? 0.44 : industrial ? 0.29 : stone ? 0.23 : 0.26},${glass || munger ? 0.38 : retail ? 0.36 : industrial ? 0.13 : 0.28});
      ${retail ? `opening=mix(vec2(.445,.39),vec2(.27,.28),smoothstep(.96,1.04,frontage.y));` : ""}
      p.y-=${industrial ? 0.18 : 0.045};
      float groundMask=smoothstep(-.02,.06,frontage.y);
      float frame=rectangle(p,opening+.023,aa)*groundMask;
      float windowPane=rectangle(p,opening,aa)*groundMask;
      vec2 UV=frontage*vec2(1.35,1.18);
      vec3 surfaceColor=texture2D(map,UV).rgb;
      vec3 masonry=surfaceColor*mix(vec3(.97),vColor.rgb,.27);
      float ledge=rectangle(p+vec2(0.,opening.y+.033),vec2(opening.x+.06,.027),aa)*groundMask;
      ${munger && stoneBands ? `float baseCourse=1.-smoothstep(.79,.82,frontage.y); float upperCourse=smoothstep(5.92,5.97,frontage.y); float thinCourse=rectangle(vec2(0.,frontage.y-1.02),vec2(1.,.042),vec2(.01,aa.y)); float stoneCoverage=max(max(baseCourse,upperCourse),thinCourse); masonry=mix(masonry,texture2D(stoneBands,frontage*.88).rgb,stoneCoverage);` : ""}
      ${
        detail
          ? `
      // R/G hold tangent slopes and B holds roughness. Use one sample at street level.
      float finishWeight=(1.-max(frame,ledge))*(1.-smoothstep(144.,3025.,dot(vViewPosition,vViewPosition)));
      ${bandDetail ? `bool useBand=stoneCoverage>.5; finishWeight*=useBand ? bandDetailReady : detailReady;` : "finishWeight*=detailReady;"}
      vec3 wallFinish=vec3(.5,.5,.87);
      if(finishWeight>.002){
        ${
          bandDetail
            ? `if(useBand) wallFinish=texture2D(bandDetail,frontage*.88).rgb;
        else`
            : ""
        } wallFinish=texture2D(normalMap,UV).rgb;
      }
      `
          : ""
      }
      ${type === "walls" || civic || retail ? `
      // Surveyed stone, glass, siding and the Munger landmark use separate finishes.
      // Preserve mortar contrast while varying brick firing by stable building id.
      float firing=fract(identity*17.73+.39);
      float luma=dot(surfaceColor,vec3(.2126,.7152,.0722));
      vec3 buff=luma*vec3(2.95,2.33,1.61);
      vec3 clay=mix(masonry*vec3(1.16,1.21,1.12),buff,smoothstep(.36,.79,firing));
      masonry=mix(clay,luma*vec3(1.31,1.28,1.21),smoothstep(.79,.91,firing));
      masonry*=mix(vec3(1.),.65+vColor.rgb,.46);
      float base=1.-smoothstep(.09-aa.y,.09+aa.y,frontage.y);
      masonry=mix(masonry,vec3(.25,.23,.20)*(.81+luma),base);
      float lintel=rectangle(p-vec2(0.,opening.y+.048),vec2(opening.x+.044,.027),aa);
      float trim=smoothstep(.08,.12,identity)*(1.-smoothstep(.055,.13,aa.y));
      masonry=mix(masonry,vec3(.39,.356,.298),lintel*trim*groundMask);
      ` : ""}
      float floorShade=mix(.59,1.,smoothstep(-.05,.78,frontage.y));
      masonry*=floorShade*mix(.90,1.06,identity);
      ${industrial ? `masonry=mix(vec3(.27,.29,.28),vColor.rgb,.29)*(1.-.16*(1.-smoothstep(.04,.16,abs(fract(UV.x*12.)-.5)))*(1.-smoothstep(.02,.12,fwidth(UV.x))));` : ""}
      ${glass ? `masonry=mix(vec3(.20,.23,.25),vColor.rgb,.15);` : ""}
      ${house ? `float siding=1.-smoothstep(.019,.07,abs(fract(frontage.y*18.)-.5));masonry=mix(vec3(.45,.43,.36),vColor.rgb,.37)*(1.-.17*siding*(1.-smoothstep(.003,.05,fwidth(frontage.y))));` : ""}
      ${civic ? `float band=1.-smoothstep(.026,.056,abs(fract(frontage.y)-.06));masonry=mix(masonry,vec3(.42,.39,.31),band*.72);` : ""}
      float ledgeShade=rectangle(p+vec2(.008,opening.y+.075),vec2(opening.x+.042,.026),aa)*groundMask;
      masonry=mix(masonry,vec3(.41,.39,.32),ledge)* (1.-.36*ledgeShade);
      diffuseColor.rgb=mix(masonry,vec3(.085,.089,.088),frame);
      // Parallax through a virtual recess, from real viewing direction in wall UV space.
      vec3 view=normalize(vViewPosition), wallNormal=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
      vec3 along=dFdy(vViewPosition)*dFdx(frontage.y)-dFdx(vViewPosition)*dFdy(frontage.y);
      vec3 up=dFdx(vViewPosition)*dFdy(frontage.x)-dFdy(vViewPosition)*dFdx(frontage.x);
      float facing=max(.26,abs(dot(view,wallNormal)));
      vec2 shift=vec2(dot(view,along)/max(.00001,length(along)),dot(view,up)/max(.00001,length(up)))*.14/facing;
      vec2 room=p+clamp(shift,-.34,.34);
      float back=rectangle(room,opening*.85,aa);
      float blind=smoothstep(.20,.24,room.y + (bayId-.5)*.45);
      vec3 glassColor=mix(vec3(.074,.105,.111),vec3(.034,.057,.063),back);
      glassColor=mix(glassColor,vec3(.22,.24,.23),blind*.57);
      glassColor*=mix(.79,1.13,bayId);
      // A shallow viewing angle sees more reflected daylight and less of the room.
      float grazing=pow(1.-clamp(facing,0.,1.),3.);
      glassColor=mix(glassColor,vec3(.28,.34,.36),grazing*(1.-night)*.72);
      // The reflected horizon tracks the camera, while transoms and blinds stay
      // attached to the bay. Fade subpixel frame elements in the distance.
      vec3 reflection=inverseTransformDirection(reflect(-view,wallNormal),viewMatrix);
      float sky=smoothstep(-.08,.34,reflection.y);
      glassColor=mix(glassColor,vec3(.29,.45,.57),sky*(.48+.15*bayId)*(1.-night));
      float transom=1.-smoothstep(.007,.014+aa.y,abs(p.y-opening.y*.48));
      windowPane*=1.-transom*.86*(1.-smoothstep(.017,.068,aa.y));
      float mullion=(1.-smoothstep(.008,.018+aa.x,abs(p.x)))*${industrial ? 0.3 : 0.75};
      windowPane*=1.-mullion;
      diffuseColor.rgb=mix(diffuseColor.rgb,glassColor,windowPane);
      // Replace unresolved bays with their mean coverage instead of shimmering
      // between lit windows and brick. A soft contact band anchors the facade.
      float coverage=4.*opening.x*opening.y*groundMask;
      diffuseColor.rgb=mix(diffuseColor.rgb,mix(masonry,vec3(.107,.144,.159),coverage),bayFade);
      diffuseColor.rgb*=mix(.69,1.,smoothstep(-.07,.23,frontage.y));
      windowPane=mix(windowPane,coverage,bayFade);
      float lamp=windowPane * mix(smoothstep(.59,.62,bayId),.4,bayFade)*night;
    `,
        )
        .replace("#include <color_fragment>", "")
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>\nroughnessFactor=mix(${detail ? "mix(.87,wallFinish.b,finishWeight)" : ".87"},.13,windowPane);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          detail
            ? `
          if(finishWeight>.002){
            vec2 slopes=(wallFinish.rg*2.-1.)*finishWeight;
            normal=normalize(tbn*vec3(slopes,sqrt(max(0.,1.-dot(slopes,slopes)))));
          }`
            : "#include <normal_fragment_maps>",
        )
        .replace(
          "#include <metalnessmap_fragment>",
          "#include <metalnessmap_fragment>\nmetalnessFactor=windowPane*.42;",
        )
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=lamp*mix(vec3(.34,.19,.075),vec3(.29,.27,.20),bayId);",
        );
  };
  return material;
}

export class RealityMaterials {
  readonly reflection = new PavementReflection();
  readonly byKind = new Map<string, THREE.MeshStandardMaterial>();
  readonly night = { value: 0 };
  readonly wet = { value: 0 };
  readonly snow = { value: 0 };
  readonly phase = { value: new THREE.Vector2() };
  /** 0 keeps the flat reference asphalt. 1 shows the finer aggregate. */
  readonly streetDetail = { value: 1 };
  readonly textures: THREE.Texture[] = [];
  sky?: THREE.Texture;
  closed = false;
  constructor(
    asphaltColor: THREE.Texture,
    asphaltNormal: THREE.Texture,
    onReady: () => void,
    studioMasonry = false,
  ) {
    const loader = new THREE.TextureLoader();
    const texture = (file: string, color = true) => {
      const result = loader.load("/realworld/" + file);
      result.wrapS = result.wrapT = THREE.RepeatWrapping;
      if (color) Object.assign(result, { colorSpace: "srgb" });
      result.anisotropy = 8;
      this.textures.push(result);
      return result;
    };
    const brick = texture(
        studioMasonry ? "thompson-brick.webp" : "reality-brick.webp",
      ),
      stone = texture("reality-stone.webp"),
      bands = studioMasonry ? texture("thompson-limestone.webp") : undefined;
    const packedDetail = (file: string): MasonryDetail => {
      const ready = { value: 0 };
      const result = loader.load(
        "/realworld/higgsfield/" + file,
        () => {
          if (this.closed) return;
          ready.value = 1;
          onReady();
        },
        undefined,
        () => {},
      );
      result.wrapS = result.wrapT = THREE.RepeatWrapping;
      result.anisotropy = 8;
      this.textures.push(result);
      return { texture: result, ready };
    };
    const brickDetail = studioMasonry
      ? packedDetail(finishes.masonry.brick.file)
      : undefined;
    const limestoneDetail = studioMasonry
      ? packedDetail(finishes.masonry.limestone.file)
      : undefined;
    for (const type of facades)
      this.byKind.set(
        type,
        facadeMaterial(
          type,
          type === "walls-stone" ? stone : brick,
          this.night,
          type === "walls-munger" ? bands : undefined,
          /^(walls|walls-munger|walls-civic|walls-retail)$/.test(type)
            ? brickDetail
            : undefined,
          type === "walls-munger" ? limestoneDetail : undefined,
        ),
      );
    const roughness = loadStudioSurface(loader, "asphalt-rough.webp", onReady);
    roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;
    roughness.anisotropy = asphaltColor.anisotropy;
    this.textures.push(roughness);
    const pavement = new THREE.MeshStandardMaterial({
      map: asphaltColor,
      roughnessMap: roughness,
      normalMap: asphaltNormal,
      roughness: 1,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    pavement.normalScale.setScalar(0.68);
    pavement.onBeforeCompile = (s) => {
      s.uniforms.streetMirror = this.reflection.image;
      s.uniforms.mirrorMatrix = this.reflection.projection;
      s.uniforms.mirrorLevel = this.reflection.level;
      s.uniforms.mirrorStrength = this.reflection.strength;
      s.uniforms.wetRoad = this.wet;
      s.uniforms.snowRoad = this.snow;
      s.uniforms.surfacePhase = this.phase;
      s.uniforms.streetDetail = this.streetDetail;
      s.vertexShader =
        "varying vec2 mappedLane; varying vec2 street; varying vec4 mirrored; varying float streetY; uniform mat4 mirrorMatrix; uniform vec2 surfacePhase; uniform float streetDetail;\n" +
        s.vertexShader.replace(
          "#include <uv_vertex>",
          "#include <uv_vertex>\nvec4 pavementWorld=modelMatrix*vec4(position,1.);mirrored=mirrorMatrix*pavementWorld;streetY=pavementWorld.y;street=pavementWorld.xz+surfacePhase; vMapUv=street/2.8; vNormalMapUv=vMapUv; vRoughnessMapUv=vMapUv; mappedLane=uv;",
        );
      s.fragmentShader =
        "varying vec2 mappedLane;varying vec2 street;varying vec4 mirrored;varying float streetY;uniform sampler2D streetMirror;uniform float mirrorLevel,mirrorStrength;uniform float wetRoad,snowRoad,streetDetail;\n" +
        s.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
        vec3 aggregate=texture2D(map,vMapUv).rgb;
        float wearZone=.5+.25*sin(street.x*.19+street.y*.11)*cos(street.y*.17-street.x*.07);
        float damp=(.62+.38*smoothstep(.18,.7,wearZone))*wetRoad;
        // Blend rotated repeats near the road. The worn profile skips the second lookup when off.
        if(streetDetail>.5){
          mat2 rotation=mat2(.6,.8,-.8,.6);
          vec3 second=texture2D(map,rotation*vMapUv*.72+vec2(.31,.17)).rgb;
          aggregate=mix(aggregate,second,.26+.32*wearZone);
        }
        // Retain aggregate at grazing angles and vary the binder on a longer
        // scale than the repeating normal map. Neither depends on route position.
        aggregate=mix(aggregate,vec3(.087,.089,.092),.10)*(.73+.26*wearZone);
        diffuseColor.rgb=clamp(aggregate,vec3(.025),vec3(.35))*mix(.57,.25,damp);
        ${roadWear}
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.70,.73,.75),snowRoad*smoothstep(.40,.74,wearZone)*.62);
      `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            "#include <roughnessmap_fragment>\nroughnessFactor=mix(.68+roughnessFactor*.30,.12,damp);",
          )
          .replace(
            "#include <opaque_fragment>",
            `
            if(mirrorStrength>.5 && mirrored.w>.1 && damp>.4){
              vec2 uv=mirrored.xy/mirrored.w*.5+.5;
              uv+=.0015*vec2(sin(street.y*4.),cos(street.x*3.));
              vec2 margin=min(uv,1.-uv);
              float edge=smoothstep(0.,.06,min(margin.x,margin.y))*(1.-smoothstep(.25,1.1,abs(streetY-mirrorLevel)));
              float fresnel=pow(1.-abs(dot(normalize(vViewPosition),normal)),2.);
              outgoingLight=mix(outgoingLight,texture2D(streetMirror,uv).rgb,edge*(.05+.47*fresnel)*damp*damp);
            }
            #include <opaque_fragment>
          `,
          );
    };
    this.byKind.set("road", pavement);
    this.byKind.set("parking", pavement);
    void import("three/examples/jsm/loaders/HDRLoader.js")
      .then(({ HDRLoader }) =>
        new HDRLoader().loadAsync("/realworld/daylight.hdr"),
      )
      .then((sky) => {
        if (this.closed) {
          sky.dispose();
          return;
        }
        sky.mapping = THREE.EquirectangularReflectionMapping;
        this.sky = sky;
        onReady();
      })
      .catch(() => {
        /* Analytic sky and hemisphere illumination remain available. */
      });
  }
  // Use a common local tangent origin for neighbouring scene windows.
  anchor(lon: number, lat: number) {
    const center: Coord = [lon, lat];
    const nearby =
      Math.abs(lon - campus[0]) < 0.42 && Math.abs(lat - campus[1]) < 0.42;
    const origin: Coord = nearby ? campus : [Math.round(lon), Math.round(lat)];
    this.phase.value.fromArray(frame(origin).toLocal(center));
  }
  weather(options: SceneEnvironment) {
    this.night.value =
      1 -
      daylight(options.hour, options.latitude, options.dayOfYear).illumination;
    this.wet.value = options.weather === "rain" ? 1 : 0;
    this.snow.value = options.weather === "snow" ? 1 : 0;
  }
  dispose() {
    this.closed = true;
    this.reflection.release();
    this.sky?.dispose();
    for (const texture of this.textures) texture.dispose();
    for (const material of new Set(this.byKind.values())) material.dispose();
  }
}
