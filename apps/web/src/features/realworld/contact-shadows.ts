import {
  DynamicDrawUsage,
  InstancedMesh,
  PlaneGeometry,
  ShaderMaterial,
} from "three";

// Soft grounding stays with the interpolated pose between sun-map refreshes.
// The geometry is horizontal in local space so the car's full tilt can be reused.
export function contactShadows(capacity: number) {
  const geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 footprint;
      void main() {
        footprint = uv * 2. - 1.;
        vec4 point = vec4(position, 1.);
        #ifdef USE_INSTANCING
          point = instanceMatrix * point;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * point;
      }`,
    fragmentShader: `
      varying vec2 footprint;
      void main() {
        vec2 q = footprint * footprint;
        float opacity = .54 * (1. - smoothstep(.01, .94, dot(q, q)));
        gl_FragColor = vec4(.035, .04, .055, opacity);
      }`,
  });
  const shadows = new InstancedMesh(geometry, material, capacity);
  shadows.name = "Ground contact";
  shadows.count = 0;
  shadows.instanceMatrix.setUsage(DynamicDrawUsage);
  shadows.frustumCulled = false;
  return shadows;
}
