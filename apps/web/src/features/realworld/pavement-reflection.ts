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
    if (now - this.last < 160) return;
    this.last = now;
    if (!this.target)
      this.target = new THREE.WebGLRenderTarget(320, 180, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        stencilBuffer: false,
      });
    const previous = renderer.getRenderTarget(),
      autoShadow = renderer.shadowMap.autoUpdate,
      needsShadow = renderer.shadowMap.needsUpdate;
    const m = this.mirror;
    m.copy(camera, false);
    m.layers.set(reflectionLayer);
    camera.getWorldDirection(this.direction);
    this.direction.y *= -1;
    m.position.y = ground * 2 - camera.position.y;
    m.up.set(0, -1, 0);
    m.lookAt(this.direction.add(m.position));
    m.updateMatrixWorld();
    this.projection.value.multiplyMatrices(
      m.projectionMatrix,
      m.matrixWorldInverse,
    );
    this.level.value = ground;
    try {
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = false;
      renderer.setRenderTarget(this.target);
      renderer.render(scene, m);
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
