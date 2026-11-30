declare module "three/examples/jsm/loaders/HDRLoader.js" {
  export class HDRLoader {
    loadAsync(url: string): Promise<import("three").DataTexture>;
  }
}
