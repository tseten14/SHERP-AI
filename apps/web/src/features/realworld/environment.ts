import * as THREE from "three";

export type Weather = "clear" | "overcast" | "rain" | "snow";
export type SceneEnvironment = {
  hour: number;
  weather: Weather;
  perception: boolean;
  latitude?: number;
  dayOfYear?: number;
};

/** Solar hour angle is measured from local apparent noon, independent of civil time zones.
 * Fractional-year declination approximation from NOAA's General Solar Position Calculations.
 * The light points east/up/south in the local rendering frame. */
export function daylight(hour: number, latitude = 42.28, dayOfYear = 172) {
  const rad = Math.PI / 180;
  const phi = latitude * rad,
    hourAngle = (hour - 12) * 15 * rad;
  const yearAngle = (2 * Math.PI * (dayOfYear - 1)) / 365;
  const declination =
    0.006918 -
    0.399912 * Math.cos(yearAngle) +
    0.070257 * Math.sin(yearAngle) -
    0.006758 * Math.cos(2 * yearAngle) +
    0.000907 * Math.sin(2 * yearAngle) -
    0.002697 * Math.cos(3 * yearAngle) +
    0.00148 * Math.sin(3 * yearAngle);
  const cd = Math.cos(declination),
    sd = Math.sin(declination);
  const y = Math.sin(phi) * sd + Math.cos(phi) * cd * Math.cos(hourAngle);
  return {
    direction: new THREE.Vector3(
      -cd * Math.sin(hourAngle),
      y,
      Math.sin(phi) * cd * Math.cos(hourAngle) - Math.cos(phi) * sd,
    ),
    illumination: THREE.MathUtils.smoothstep(y, -0.12, 0.36),
    warmth: 1 - THREE.MathUtils.smoothstep(Math.abs(y), 0.025, 0.42),
  };
}

export class Atmosphere {
  readonly hemisphere = new THREE.HemisphereLight();
  readonly sun = new THREE.DirectionalLight();
  readonly horizon = new THREE.Color();
  private readonly direction = new THREE.Vector3();
  get solarHeight() {
    return this.direction.y;
  }
  private readonly focus = new THREE.Vector3();
  private readonly skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      horizon: { value: this.horizon },
      zenith: { value: new THREE.Color() },
      direction: { value: this.direction },
      lightColor: { value: new THREE.Color() },
      sunStrength: { value: 1 },
      hdrSky: { value: null as THREE.Texture | null },
      photographed: { value: 0 },
      coverage: { value: 0 },
      skyTime: { value: 0 },
      day: { value: 1 },
    },
    vertexShader: `
      varying vec3 skyRay;
      void main() {
        skyRay = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      varying vec3 skyRay;
      uniform vec3 zenith, horizon, direction, lightColor;
      uniform float sunStrength, photographed, coverage, skyTime, day; uniform sampler2D hdrSky;
      void main() {
        vec3 ray = normalize(skyRay);
        float altitude = pow(clamp(ray.y, 0., 1.), 0.39);
        float align = max(0., dot(ray, direction));
        vec3 sky = mix(horizon, zenith, altitude);
        sky += lightColor * sunStrength * (0.2 * pow(align, 30.) + 0.9 * smoothstep(.9996, .99995, align));
        if(photographed>.5 && ray.y>0.) {
          vec2 p=vec2(atan(ray.z,ray.x)*.15915494+.5+skyTime*.00014, asin(clamp(ray.y,-1.,1.))*.31830989+.5);
          vec3 clouds=texture2D(hdrSky,vec2(fract(p.x),p.y)).rgb;
          clouds=clamp(clouds*.73,vec3(0.),vec3(2.5));
          float grey=dot(clouds,vec3(.2126,.7152,.0722));
          clouds=mix(clouds,vec3(.63,.66,.68)*(.62+.38*grey),coverage);
          sky=mix(sky,clouds,day*smoothstep(.045,.31,ray.y)*.73);
        }
        gl_FragColor = vec4(sky, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  readonly sky = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 12),
    this.skyMaterial,
  );
  private readonly warm = new THREE.Color("#efa778");
  private readonly cloud = new THREE.Color("#a7b0b6");

  constructor() {
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -100;
    Object.assign(this.sun.shadow.camera, {
      left: -80,
      right: 80,
      top: 80,
      bottom: -80,
      near: 0.5,
      far: 440,
    });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.24;
    this.sun.shadow.bias = -0.00035;
  }

  set(
    { hour, weather, latitude, dayOfYear }: SceneEnvironment,
    fog: THREE.Fog,
    range: number,
  ) {
    const { direction, illumination, warmth } = daylight(
      hour,
      latitude,
      dayOfYear,
    );
    const cover = { clear: 0, overcast: 0.78, rain: 0.94, snow: 0.85 }[weather];
    this.skyMaterial.uniforms.day.value = illumination;
    this.skyMaterial.uniforms.coverage.value = cover;
    this.direction.copy(direction);
    this.horizon
      .set("#25313d")
      .lerp(new THREE.Color("#bfd9eb"), illumination)
      .lerp(this.warm, warmth * 0.53)
      .lerp(this.cloud, cover * illumination);
    this.skyMaterial.uniforms.zenith.value
      .set("#0d192b")
      .lerp(new THREE.Color("#407fba"), illumination)
      .lerp(this.cloud, cover * illumination);
    this.sun.color.set("#fff2da").lerp(this.warm, warmth);
    this.skyMaterial.uniforms.lightColor.value.copy(this.sun.color);
    this.skyMaterial.uniforms.sunStrength.value = (1 - cover) * illumination;
    this.sun.intensity =
      2.25 *
      illumination *
      (1 - cover * 0.87) *
      THREE.MathUtils.smoothstep(direction.y, -0.01, 0.08);
    this.hemisphere.color
      .set("#9cbbd0")
      .lerp(new THREE.Color("#dcebf1"), illumination);
    this.hemisphere.groundColor.set("#51483c");
    // Keep silhouettes and the unlit side of a crossing readable at dusk.
    this.hemisphere.intensity = 0.98 + illumination * (0.68 + cover * 0.42);
    fog.color.copy(this.horizon);
    const visibility = { clear: 1, overcast: 0.88, rain: 0.49, snow: 0.35 }[
      weather
    ];
    // Start aerial perspective within sight of the driver on large saved maps.
    fog.near = Math.min(125, range * 0.52) * visibility;
    fog.far = range * 1.37 * visibility;
  }

  setRealitySky(sky: THREE.Texture | null) {
    this.skyMaterial.uniforms.hdrSky.value = sky;
    this.skyMaterial.uniforms.photographed.value = sky ? 1 : 0;
  }
  follow(camera: THREE.Camera, elapsed = 0) {
    this.skyMaterial.uniforms.skyTime.value = elapsed;
    // Snap the shadow projection to its texel grid to suppress shimmering.
    camera
      .getWorldDirection(this.focus)
      .multiplyScalar(32)
      .add(camera.position);
    this.focus.x = Math.round(this.focus.x * 4) / 4;
    this.focus.z = Math.round(this.focus.z * 4) / 4;
    this.sun.target.position.copy(this.focus);
    this.sun.position.copy(this.direction).multiplyScalar(200).add(this.focus);
  }

  dispose() {
    this.sun.shadow.dispose();
  }
}

/** A camera-local precipitation volume animated on the GPU, allocated once. */
export class Precipitation {
  private readonly material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      elapsed: { value: 0 },
      snow: { value: 0 },
      alpha: { value: 0.32 },
    },
    vertexShader: `
      uniform float elapsed, snow;
      void main() {
        float fall = mix(15.,1.5,snow);
        vec3 p = position;
        p.y = mod(p.y - elapsed * fall, 24.) - 12.;
        p.x += sin(position.y + elapsed * .9) * snow * .55;
        vec4 mv = modelViewMatrix * vec4(p,1.);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(mix(12.,28.,snow) / max(1.,-mv.z), 1., mix(3.,4.,snow));
      }`,
    fragmentShader: `
      uniform float alpha;
      void main() {
        float a = 1. - smoothstep(.2,.5,length(gl_PointCoord - .5));
        gl_FragColor = vec4(.82,.89,.93, alpha * a);
        #include <colorspace_fragment>
      }`,
  });
  readonly points: THREE.Points;
  constructor() {
    let seed = 1907;
    const sample = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const positions = new Float32Array(1200 * 3);
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] = (sample() - 0.5) * 36;
      positions[i + 1] = sample() * 24;
      positions[i + 2] = (sample() - 0.5) * 36;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }
  set(weather: Weather, low: boolean) {
    this.points.visible = weather === "rain" || weather === "snow";
    this.material.uniforms.snow.value = Number(weather === "snow");
    this.material.uniforms.alpha.value = weather === "snow" ? 0.78 : 0.34;
    this.points.geometry.setDrawRange(0, low ? 360 : 1200);
  }
  update(camera: THREE.Camera, elapsed: number) {
    this.points.position.copy(camera.position);
    this.material.uniforms.elapsed.value = elapsed;
  }
}
