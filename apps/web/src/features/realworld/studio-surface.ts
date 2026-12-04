import { TextureLoader, type Texture } from "three";

/** Retain the material's texture handle if the optional studio file is unavailable. */
export function loadStudioSurface(
  loader: TextureLoader,
  file: string,
  ready?: (texture: Texture) => void,
) {
  let disposed = false;
  const texture = loader.load(
    "/realworld/studio/" + file,
    (loaded) => {
      if (!disposed) ready?.(loaded);
    },
    undefined,
    () => {
      if (disposed) return;
      loader.load(
        "/realworld/" + file,
        (fallback) => {
          if (!disposed) {
            texture.image = fallback.image;
            texture.needsUpdate = true;
            ready?.(texture);
          }
          fallback.dispose();
        },
        undefined,
        () => {},
      );
    },
  );
  texture.addEventListener("dispose", () => {
    disposed = true;
  });
  return texture;
}
