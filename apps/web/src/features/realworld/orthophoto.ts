import {
  aerialTone,
  aerialSample,
  rasterProjection,
  rasterUV,
} from "./raster-projection";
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
    ...rasterProjection(center, orthoBounds),
  };
}

/** Static public-domain 2024 NAIP crop. Each world has its own metric origin.
 * World-position coordinates keep the previous streamed mesh registered during handoff.
 */
export class Orthophoto {
  private readonly texture = { value: null as THREE.Texture | null };
  private readonly u = { value: new THREE.Vector3() };
  private readonly v = { value: new THREE.Vector4() };
  private readonly strength = { value: 0 };
  private image?: THREE.Texture;
  private enabled = true;
  private overlaps = false;
  private ready = false;
  private closed = false;
  constructor(
    private readonly redraw: () => void,
    private readonly maxAnisotropy: () => number = () => 1,
  ) {}
  attach(material: THREE.Material) {
    const previous = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + "/orthophoto-2024";
    material.onBeforeCompile = (shader, renderer) => {
      previous(shader, renderer);
      shader.uniforms.orthoImage = this.texture;
      shader.uniforms.orthoU = this.u;
      shader.uniforms.orthoV = this.v;
      shader.uniforms.orthoAmount = this.strength;
      shader.vertexShader =
        "varying vec2 orthoXZ;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n orthoXZ = (modelMatrix * vec4(position,1.)).xz;",
        );
      shader.fragmentShader =
        aerialTone +
        "varying vec2 orthoXZ; uniform sampler2D orthoImage; uniform vec3 orthoU; uniform vec4 orthoV; uniform float orthoAmount;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        if (orthoAmount > 0.) {
          vec2 p = ${rasterUV("orthoXZ", "ortho")};
          vec2 margin = min(p, 1.-p);
          float edge = smoothstep(0.,.008,min(margin.x,margin.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, ${aerialSample("orthoImage", "p")}, orthoAmount*edge);
        }`,
        );
    };
  }
  setWindow(center: Coord, radius: number) {
    const { sw, ne, u, v } = orthoWindow(center);
    this.u.value.fromArray(u);
    this.v.value.fromArray(v);
    this.overlaps =
      sw[0] < radius && ne[0] > -radius && sw[1] > -radius && ne[1] < radius;
    this.setEnabled(this.enabled);
  }
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (this.overlaps && enabled && !this.image) {
      this.image = new THREE.TextureLoader().load(
        "/realworld/ann-arbor-naip-2024.webp",
        (texture) => {
          if (this.closed) return;
          this.ready = true;
          texture.anisotropy = Math.min(8, this.maxAnisotropy());
          texture.minFilter = THREE.LinearMipmapLinearFilter;
          texture.magFilter = THREE.LinearFilter;
          texture.needsUpdate = true;
          Object.assign(texture, { colorSpace: "srgb" });
          this.texture.value = texture;
          this.setEnabled(this.enabled);
          this.redraw();
        },
        undefined,
        () => {
          this.image?.dispose();
          this.image = undefined;
        },
      );
    }
    this.strength.value =
      this.enabled && this.overlaps && this.ready ? 0.92 : 0;
  }
  dispose() {
    this.closed = true;
    this.image?.dispose();
  }
}
