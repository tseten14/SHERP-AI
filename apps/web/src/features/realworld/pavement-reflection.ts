import * as THREE from "three";

export const reflectionLayer = 2;
export class PavementReflection {
  readonly image = { value: null as THREE.Texture | null };
  readonly projection = { value: new THREE.Matrix4() };
  readonly level = { value: 0 };
  readonly strength = { value: 0 };
  private target?: THREE.WebGLRenderTarget;
  private readonly mirror = new THREE.PerspectiveCamera();
  private readonly direction = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private last = -Infinity;
  private hardware?: boolean;

  update(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    ground: number,
    enabled: boolean,
  ) {
    if (
      !enabled ||
      camera.position.y - ground > 24 ||
      renderer.domElement.clientWidth < 780
    ) {
      this.release();
      return;
    }
    if (this.hardware === undefined) {
      const gl = renderer.getContext(),
        ext = gl.getExtension("WEBGL_debug_renderer_info");
      // Conservatively retain the HDR reflection when the driver is unknown.
      this.hardware =
        !!ext &&
        !/swiftshader|llvmpipe|software|mali|adreno|apple gpu/i.test(
          String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)),
        );
    }
    if (!this.hardware) return;
    const now = performance.now();
    // A previous projection is only reusable while the eye is still. At 8x
    // the old 160 ms interval could leave reflections a whole block behind.
    if (
      now - this.last < 120 &&
      this.eye.distanceToSquared(camera.position) < 0.000001 &&
      1 - Math.abs(this.rotation.dot(camera.quaternion)) < 1e-9 &&
      Math.abs(this.mirror.fov - camera.fov) < 0.001 &&
      this.mirror.aspect === camera.aspect &&
      this.level.value === ground &&
      !renderer.shadowMap.needsUpdate
    )
      return;
    if (!this.target)
      this.target = new THREE.WebGLRenderTarget(384, 216, {
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        stencilBuffer: false,
      });
    const previous = renderer.getRenderTarget(),
      autoShadow = renderer.shadowMap.autoUpdate,
      needsShadow = renderer.shadowMap.needsUpdate;
    const m = this.mirror;
    m.copy(camera, false);
    // Only nearby walls and trees contribute to the wet street. Keep the sky
    // and a little overscan around the edges for the roughness filter.
    m.far = Math.min(camera.far, 180);
    m.zoom *= 0.91;
    m.updateProjectionMatrix();
    m.layers.set(reflectionLayer);
    camera.getWorldDirection(this.direction);
    this.direction.y *= -1;
    m.position.y = ground * 2 - camera.position.y;
    m.up.set(0, -1, 0);
    m.lookAt(this.direction.add(m.position));
    m.updateMatrixWorld();
    try {
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = false;
      renderer.setRenderTarget(this.target);
      renderer.render(scene, m);
      this.last = now;
      this.eye.copy(camera.position);
      this.rotation.copy(camera.quaternion);
      this.projection.value.multiplyMatrices(
        m.projectionMatrix,
        m.matrixWorldInverse,
      );
      this.level.value = ground;
      this.image.value = this.target.texture;
      this.strength.value = 1;
    } finally {
      renderer.setRenderTarget(previous);
      renderer.shadowMap.autoUpdate = autoShadow;
      renderer.shadowMap.needsUpdate = needsShadow;
    }
  }
  release() {
    this.strength.value = 0;
    this.image.value = null;
    this.target?.dispose();
    this.target = undefined;
    this.last = -Infinity;
  }
}
