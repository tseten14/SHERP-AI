import { bayLayout, streetElevation, glazing } from "./facade-shader";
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
  rooms: MasonryDetail,
  context: MasonryDetail,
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
  const munger = type === "walls-munger";
  material.customProgramCacheKey = () =>
    `reality-facade-${type}${detail ? "-pbr" : ""}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.night = night;
    shader.uniforms.rooms = { value: rooms.texture };
    shader.uniforms.roomReady = rooms.ready;
    shader.uniforms.contextAtlas = { value: context.texture };
    shader.uniforms.contextReady = context.ready;
    if (stoneBands) shader.uniforms.stoneBands = { value: stoneBands };
    if (detail) shader.uniforms.detailReady = detail.ready;
    if (bandDetail) {
      shader.uniforms.bandDetail = { value: bandDetail.texture };
      shader.uniforms.bandDetailReady = bandDetail.ready;
    }
    shader.vertexShader =
      "attribute float buildingDepth; attribute vec4 facadeLayout; varying vec4 fitted; varying vec2 frontage; varying float identity;\n" +
      shader.vertexShader
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nfitted=facadeLayout; frontage=uv; identity=fract(buildingDepth*625000.);",
        )
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\ngl_Position.z+=buildingDepth*gl_Position.w;",
        );
    shader.fragmentShader =
      `
      varying vec2 frontage; varying float identity; uniform float night;
      varying vec4 fitted; uniform sampler2D rooms; uniform float roomReady;
      uniform sampler2D contextAtlas; uniform float contextReady;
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
      ${bayLayout}
      ${munger && stoneBands ? `float baseCourse=1.-smoothstep(.79,.82,frontage.y); float upperCourse=smoothstep(5.92,5.97,frontage.y); float thinCourse=rectangle(vec2(0.,frontage.y-1.02),vec2(1.,.042),vec2(.01,aa.y)); float stoneCoverage=max(max(baseCourse,upperCourse),thinCourse); masonry=mix(masonry,texture2D(stoneBands,frontage*.88).rgb,stoneCoverage);` : ""}
      ${
        detail
          ? `
      // R/G hold tangent slopes and B holds roughness. Use one sample at street level.
      float finishWeight=(deck || panel || curtain || home || mechanical || metal ? 0. : 1.-max(frame,ledge))*(1.-smoothstep(144.,3025.,dot(vViewPosition,vViewPosition)));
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
      ${streetElevation}
      ${glazing}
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
          "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=lamp*roomLight;",
        );
  };
  return material;
}

export class RealityMaterials {
  readonly reflection = new PavementReflection();
  readonly rearLights = { value: [new THREE.Vector3(), new THREE.Vector3()] };
  readonly rearStrength = { value: 0 };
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
    manager?: THREE.LoadingManager,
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
    const atlas = (file: string): MasonryDetail => {
      const ready = { value: 0 };
      const texture = new THREE.TextureLoader(manager).load(
        "/realworld/" + file,
        () => {
          if (this.closed) return;
          ready.value = 1;
          onReady();
        },
        undefined,
        () => {},
      );
      Object.assign(texture, { colorSpace: "srgb" });
      texture.anisotropy = 4;
      this.textures.push(texture);
      return { texture, ready };
    };
    const rooms = atlas("window-interiors.webp");
    const context = atlas("campus-reflection.webp");
    for (const type of facades)
      this.byKind.set(
        type,
        facadeMaterial(
          type,
          type === "walls-stone" ? stone : brick,
          this.night,
          rooms,
          context,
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
      polygonOffsetUnits: 2,
    });
    pavement.normalScale.setScalar(0.68);
    pavement.onBeforeCompile = (s) => {
      s.uniforms.streetMirror = this.reflection.image;
      s.uniforms.mirrorMatrix = this.reflection.projection;
      s.uniforms.mirrorLevel = this.reflection.level;
      s.uniforms.mirrorStrength = this.reflection.strength;
      s.uniforms.rearLights = this.rearLights;
      s.uniforms.rearStrength = this.rearStrength;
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
        "varying vec2 mappedLane;varying vec2 street;varying vec4 mirrored;varying float streetY;uniform sampler2D streetMirror;uniform float mirrorLevel,mirrorStrength;uniform float wetRoad,snowRoad,streetDetail,rearStrength; uniform vec3 rearLights[2];\n" +
        s.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
        vec3 aggregate=texture2D(map,vMapUv).rgb;
        float wearZone=.5+.25*sin(street.x*.19+street.y*.11)*cos(street.y*.17-street.x*.07);
        float damp=0.;
        float pooling=0.;
        if(wetRoad>.0){
          // Use the same world-space aggregate through turns and scene handoffs.
          float pores=texture2D(roughnessMap,vRoughnessMapUv*.21).g;
          pooling=smoothstep(.14,.66,wearZone+.42*(.65-pores));
          damp=(.66+.34*pooling)*wetRoad;
        }
        // Blend rotated repeats near the road. The worn profile skips the second lookup when off.
        if(streetDetail>.5){
          mat2 rotation=mat2(.6,.8,-.8,.6);
          vec3 second=texture2D(map,rotation*vMapUv*.72+vec2(.31,.17)).rgb;
          aggregate=mix(aggregate,second,.26+.32*wearZone);
        }
        // Retain aggregate at grazing angles and vary the binder on a longer
        // scale than the repeating normal map. Neither depends on route position.
        aggregate=mix(aggregate,vec3(.087,.089,.092),.10)*(.73+.26*wearZone);
        diffuseColor.rgb=clamp(aggregate,vec3(.025),vec3(.35))*mix(.57,.36,damp);
        ${roadWear}
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.70,.73,.75),snowRoad*smoothstep(.40,.74,wearZone)*.62);
      `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            "#include <roughnessmap_fragment>\nroughnessFactor=mix(.68+roughnessFactor*.30,.28,damp);",
          )
          .replace(
            "#include <opaque_fragment>",
            `
            if(mirrorStrength>.5 && mirrored.w>.1 && damp>.0){
              vec2 uv=mirrored.xy/mirrored.w*.5+.5;
              vec2 margin=min(uv,1.-uv);
              float edge=smoothstep(0.,.05,min(margin.x,margin.y));
              edge*=1.-smoothstep(.25,1.45,abs(streetY-mirrorLevel));
              // A rough film diffuses the sky and windows. Use a filtered
              // reflection instead of displacing silhouettes with sine waves.
              float grazing=1.-clamp(abs(dot(normalize(vViewPosition),nonPerturbedNormal)),0.,1.);
              float lod=mix(2.15,.84,pooling);
              vec3 reflected=textureLod(streetMirror,uv,lod).rgb;
              float grain=clamp(dot(aggregate,vec3(2.)),.25,1.);
              float film=(.063+.37*grazing*grazing)*damp*(.69+.4*grain);
              outgoingLight=mix(outgoingLight,reflected,edge*film);
            }
            if(wetRoad>.0 && rearStrength>.0){
              // Project both lamps through the pavement plane. Stretch each
              // glint along the viewing ray and break it up with asphalt grain.
              vec2 ground=cameraPosition.xz-(vViewPosition*mat3(viewMatrix)).xz;
              vec2 axle=normalize(rearLights[1].xz-rearLights[0].xz);
              vec2 back=vec2(-axle.y,axle.x);
              float sheen=0.;
              for(int i=0;i<2;i++){
                vec3 lamp=rearLights[i];
                vec2 ray=cameraPosition.xz-lamp.xz;
                float h=lamp.y-streetY;
                vec2 offset=ground-lamp.xz;
                float spread=dot(offset,back);
                if(h>.0 && h<1.8 && spread>.0 && spread<6.){
                  float travel=h/max(.1,cameraPosition.y-streetY+h);
                  vec2 axis=ray/max(.01,length(ray));
                  vec2 delta=offset-ray*travel;
                  float along=dot(delta,axis);
                  float across=dot(delta,vec2(-axis.y,axis.x));
                  float width=.115+.055*spread;
                  float blur=along*along*1.45+across*across/(width*width);
                  sheen+=exp(-blur)*smoothstep(0.,.4,spread)*(1.-smoothstep(3.,6.,spread))*max(0.,dot(axis,back));
                }
              }
              outgoingLight+=vec3(.48,.021,.007)*sheen*rearStrength*damp*clamp(aggregate.r*7.,.1,1.);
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
