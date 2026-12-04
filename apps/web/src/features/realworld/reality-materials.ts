import * as THREE from "three";
import { roadWear } from "./ground-finish";
import { PavementReflection } from "./pavement-reflection";
import { daylight, type SceneEnvironment } from "./environment";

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

// UV coordinates follow a wall in metres / bay size, independent of the scene origin.
// buildingDepth is the worker's stable per-feature seed and clip-space tie-break.
function facadeMaterial(
  type: Facade,
  surface: THREE.Texture,
  night: { value: number },
  stoneBands?: THREE.Texture,
) {
  const material = new THREE.MeshStandardMaterial({
    map: surface,
    vertexColors: true,
    roughness: 0.87,
  });
  const munger = type === "walls-munger",
    industrial = type === "walls-industrial",
    house = type === "walls-house",
    civic = type === "walls-civic",
    glass = type === "walls-urban",
    retail = type === "walls-retail",
    stone = type === "walls-stone";
  material.customProgramCacheKey = () => "reality-facade-" + type;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.night = night;
    if (stoneBands) shader.uniforms.stoneBands = { value: stoneBands };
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
      ${munger && stoneBands ? `float baseCourse=1.-smoothstep(.79,.82,frontage.y); float upperCourse=smoothstep(5.92,5.97,frontage.y); float thinCourse=rectangle(vec2(0.,frontage.y-1.02),vec2(1.,.042),vec2(.01,aa.y)); masonry=mix(masonry,texture2D(stoneBands,frontage*vec2(0.88,.88)).rgb,max(max(baseCourse,upperCourse),thinCourse));` : ""}
      float floorShade=mix(.59,1.,smoothstep(-.05,.78,frontage.y));
      masonry*=floorShade*mix(.90,1.06,identity);
      ${industrial ? `masonry=mix(vec3(.27,.29,.28),vColor.rgb,.29)*(1.-.16*(1.-smoothstep(.04,.16,abs(fract(UV.x*12.)-.5)))*(1.-smoothstep(.02,.12,fwidth(UV.x))));` : ""}
      ${glass ? `masonry=mix(vec3(.20,.23,.25),vColor.rgb,.15);` : ""}
      ${house ? `float siding=1.-smoothstep(.019,.07,abs(fract(frontage.y*18.)-.5));masonry=mix(vec3(.45,.43,.36),vColor.rgb,.37)*(1.-.17*siding*(1.-smoothstep(.003,.05,fwidth(frontage.y))));` : ""}
      ${civic ? `float band=1.-smoothstep(.026,.056,abs(fract(frontage.y)-.06));masonry=mix(masonry,vec3(.42,.39,.31),band*.72);` : ""}
      float ledge=rectangle(p+vec2(0.,opening.y+.033),vec2(opening.x+.06,.027),aa)*groundMask;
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
      // A shallow viewing angle sees more reflected daylight and less of the room.
      float grazing=pow(1.-clamp(facing,0.,1.),3.);
      glassColor=mix(glassColor,vec3(.28,.34,.36),grazing*(1.-night)*.72);
      float mullion=(1.-smoothstep(.008,.018+aa.x,abs(p.x)))*${industrial ? 0.3 : 0.75};
      windowPane*=1.-mullion;
      diffuseColor.rgb=mix(diffuseColor.rgb,glassColor,windowPane);
      float lamp=windowPane * smoothstep(.59,.62,bayId)*night;
    `,
        )
        .replace("#include <color_fragment>", "")
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor=mix(.87,.13,windowPane);",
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
    const brick = texture(studioMasonry ? "thompson-brick.webp" : "reality-brick.webp"),
      stone = texture("reality-stone.webp"),
      bands = studioMasonry ? texture("thompson-limestone.webp") : undefined;
    for (const type of facades)
      this.byKind.set(
        type,
        facadeMaterial(
          type,
          type === "walls-stone" ? stone : brick,
          this.night,
          type === "walls-munger" ? bands : undefined,
        ),
      );
    const pavement = new THREE.MeshStandardMaterial({
      map: asphaltColor,
      roughnessMap: texture("asphalt-rough.webp", false),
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
          "#include <uv_vertex>\nvec4 pavementWorld=modelMatrix*vec4(position,1.);mirrored=mirrorMatrix*pavementWorld;streetY=pavementWorld.y;street=position.xz+surfacePhase; vMapUv=street*mix(.22,.58,streetDetail); vNormalMapUv=vMapUv; vRoughnessMapUv=vMapUv; mappedLane=uv;",
        );
      s.fragmentShader =
        "varying vec2 mappedLane;varying vec2 street;varying vec4 mirrored;varying float streetY;uniform sampler2D streetMirror;uniform float mirrorLevel,mirrorStrength;uniform float wetRoad,snowRoad,streetDetail;\n" +
        s.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
        vec3 aggregate=texture2D(map,vMapUv).rgb;
        float wearZone=sin(street.x*.064+street.y*.083+sin(street.x*.17))*.5+.5;
        float damp=(.62+.38*smoothstep(.18,.7,wearZone))*wetRoad;
        float seamDistance=abs(sin(street.x*.19+sin(street.y*.27)*.23+sin(street.y*1.7)*.026));
        float tar=(1.-smoothstep(.001,.008+fwidth(seamDistance),seamDistance))*smoothstep(.55,.8,wearZone);
        vec3 asphalt=clamp(aggregate,vec3(.026),vec3(.25))*mix(.22,.09,damp);
        // Uniform across the entire draw. Skip both detail samples in the cheaper path.
        if(streetDetail>.5){
          vec3 second=texture2D(map,vec2(vMapUv.y,-vMapUv.x)*.71+.31).rgb;
          float detailFade=1.-smoothstep(.12,.7,length(fwidth(vMapUv)));
          vec3 fine=texture2D(map,vMapUv*2.4+vec2(.17,.41)).rgb;
          vec3 albedo=mix(aggregate,mix(second,fine,detailFade),smoothstep(.23,.76,wearZone));
          asphalt=clamp(albedo,vec3(.035),vec3(.30))*mix(.29,.12,damp);
        }
        diffuseColor.rgb=asphalt*(1.-.39*tar);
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
    const sidewalk = new THREE.MeshStandardMaterial({
      color: "#d4cfc3",
      roughness: 0.92,
      side: THREE.DoubleSide,
    });
    sidewalk.onBeforeCompile = (shader) => {
      shader.uniforms.surfacePhase = this.phase;
      shader.vertexShader =
        "varying vec3 walkPos; uniform vec2 surfacePhase;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nwalkPos=(modelMatrix*vec4(position,1.)).xyz; walkPos.xz+=surfacePhase;",
        );
      shader.fragmentShader =
        "varying vec3 walkPos;\n" +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `#include <color_fragment>
        vec2 cell=walkPos.xz/vec2(1.25,1.32);
        vec2 edge=abs(fract(cell)-.5);
        float width=max(fwidth(cell).x,fwidth(cell).y);
        float seam=1.-smoothstep(.015,.015+width,min(edge.x,edge.y));
        float grain=fract(sin(dot(floor(walkPos.xz*5.5),vec2(12.9,78.2)))*43758.5);
        float near=1.-smoothstep(.4,1.6,length(fwidth(walkPos.xz)));
        diffuseColor.rgb=mix(vec3(.33,.31,.27),vec3(.25,.235,.20),grain*near);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.24,.23,.21),seam*.7*near);`,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            "#include <roughnessmap_fragment>\nroughnessFactor=mix(.94,.78,grain);",
          );
    };
    this.byKind.set("concrete", sidewalk);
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
  // A periodic origin in metres keeps pavement detail continuous across local grid changes.
  anchor(lon: number, lat: number) {
    const band = Math.round(lat);
    this.phase.value.set(
      (lon * 111319.49 * Math.cos((band * Math.PI) / 180)) % 4096,
      (-lat * 111132.92) % 4096,
    );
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
