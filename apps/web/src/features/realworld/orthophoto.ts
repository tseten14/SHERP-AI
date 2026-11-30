import * as THREE from "three";
import { frame, type Coord, type XY } from "./geo";

export const orthoBounds = [-83.767, 42.26, -83.721, 42.294] as const;
export function orthoWindow(center: Coord) {
  const [west, south, east, north] = orthoBounds;
  const project = frame(center);
  const corners = [
    project.toLocal([west, south]),
    project.toLocal([east, north]),
    project.toLocal([west, north]),
    project.toLocal([east, south]),
  ];
  const sw: XY = [
    Math.min(...corners.map((p) => p[0])),
    Math.max(...corners.map((p) => p[1])),
  ];
  const ne: XY = [
    Math.max(...corners.map((p) => p[0])),
    Math.min(...corners.map((p) => p[1])),
  ];
  return {
    sw,
    ne,
    uv(x: number, z: number): XY {
      const [lon, lat] = project.toGeo(x, z);
      return [(lon - west) / (east - west), (lat - south) / (north - south)];
    },
  };
}

/** Fit the inverse geographic transform on a 3×3 grid in double precision.
 * Normalized local vertices keep the same raster coordinates after an origin shift. */
export class RasterRegistration {
  readonly domain = { value: new THREE.Vector4() };
  readonly u = { value: new THREE.Matrix3() };
  readonly v = { value: new THREE.Matrix3() };

  setWindow(center: Coord, radius: number) {
    const { sw, ne, uv } = orthoWindow(center);
    if (
      sw[0] >= radius ||
      ne[0] <= -radius ||
      sw[1] <= -radius ||
      ne[1] >= radius
    )
      return false;
    const cx = (sw[0] + ne[0]) / 2,
      cz = (sw[1] + ne[1]) / 2;
    const dx = (ne[0] - sw[0]) / 2,
      dz = (sw[1] - ne[1]) / 2;
    this.domain.value.set(cx, cz, 1 / dx, 1 / dz);
    const poly = (a: number, b: number, c: number) => [
      b,
      (c - a) / 2,
      (a + c) / 2 - b,
    ];
    const rows = [-1, 0, 1].map((z) =>
      [-1, 0, 1].map((x) => uv(cx + x * dx, cz + z * dz)),
    );
    for (const [channel, matrix] of [this.u.value, this.v.value].entries()) {
      const alongX = rows.map(([left, mid, right]) =>
        poly(left[channel], mid[channel], right[channel]),
      );
      for (let x = 0; x < 3; x++) {
        const alongZ = poly(alongX[0][x], alongX[1][x], alongX[2][x]);
        for (let z = 0; z < 3; z++) matrix.elements[z * 3 + x] = alongZ[z];
      }
    }
    return true;
  }

  attach(shader: Parameters<THREE.Material["onBeforeCompile"]>[0]) {
    if (shader.uniforms.rasterDomain) return;
    Object.assign(shader.uniforms, {
      rasterDomain: this.domain,
      rasterU: this.u,
      rasterV: this.v,
    });
    shader.vertexShader =
      "uniform vec4 rasterDomain; uniform mat3 rasterU, rasterV; varying vec2 rasterUv;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
      vec2 grid=((modelMatrix*vec4(position,1.)).xz-rasterDomain.xy)*rasterDomain.zw;
      vec3 ex=vec3(1.,grid.x,grid.x*grid.x), ez=vec3(1.,grid.y,grid.y*grid.y);
      rasterUv=vec2(dot(ex,rasterU*ez), dot(ex,rasterV*ez));`,
      );
    shader.fragmentShader = "varying vec2 rasterUv;\n" + shader.fragmentShader;
  }
}

/** Static public-domain 2022 NAIP crop. Each world has its own metric origin.
 * World-position coordinates keep the previous streamed mesh registered during handoff.
 */
export class Orthophoto {
  private readonly texture = { value: null as THREE.Texture | null };
  private readonly registration = new RasterRegistration();
  private readonly strength = { value: 0 };
  private image?: THREE.Texture;
  private enabled = true;
  private overlaps = false;
  private ready = false;
  private closed = false;
  constructor(private readonly redraw: () => void) {}
  attach(material: THREE.Material) {
    const previous = material.onBeforeCompile.bind(material);
    material.customProgramCacheKey = () => "orthophoto-ground-v2";
    material.onBeforeCompile = (shader, renderer) => {
      previous(shader, renderer);
      shader.uniforms.orthoImage = this.texture;
      this.registration.attach(shader);
      shader.uniforms.orthoAmount = this.strength;
      shader.fragmentShader =
        "uniform sampler2D orthoImage; uniform float orthoAmount;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        if (orthoAmount > 0.) {
          vec2 p = rasterUv;
          vec2 margin = min(p, 1.-p);
          float edge = smoothstep(0.,.001,min(margin.x,margin.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(orthoImage,p).rgb, orthoAmount*edge);
        }`,
        );
    };
  }
  setWindow(center: Coord, radius: number) {
    this.overlaps = this.registration.setWindow(center, radius);
    this.setEnabled(this.enabled);
  }
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (this.overlaps && enabled && !this.image) {
      this.image = new THREE.TextureLoader().load(
        "/realworld/ann-arbor-naip-2022.webp",
        (texture) => {
          if (this.closed) return;
          this.ready = true;
          Object.assign(texture, { colorSpace: "srgb" });
          this.texture.value = texture;
          this.setEnabled(this.enabled);
          this.redraw();
        },
      );
    }
    this.strength.value =
      this.enabled && this.overlaps && this.ready ? 0.83 : 0;
  }
  dispose() {
    this.closed = true;
    this.image?.dispose();
  }
}
