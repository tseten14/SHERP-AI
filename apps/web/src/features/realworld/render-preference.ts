import type { Quality } from "./render";

const key = "sherpai.realworld.graphics";
const profiles: Quality[] = [
  "Low",
  "Balanced",
  "Sharp",
  "Ultra",
  "Reality View",
  "Reality+",
];

export function initialProfile(
  canvas: HTMLCanvasElement,
  recovering: boolean,
): Quality {
  if (recovering) return "Balanced";
  try {
    const stored = localStorage.getItem(key) as Quality;
    if (profiles.includes(stored)) return stored;
  } catch {
    /* Private browsing may disable preference storage. */
  }
  if (!matchMedia("(min-width: 901px) and (pointer: fine)").matches)
    return "Balanced";
  const gl = canvas.getContext("webgl2");
  if (!gl) return "Balanced";
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = ext
    ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
    : "";
  if (
    gl.getParameter(gl.MAX_TEXTURE_SIZE) < 8192 ||
    !renderer ||
    /swiftshader|software|llvmpipe|basic render|microsoft basic/i.test(renderer)
  )
    return "Balanced";
  return /Apple M[0-9]|NVIDIA|Radeon RX|Intel.*Arc/i.test(renderer)
    ? "Reality View"
    : "Balanced";
}

export function saveProfile(profile: Quality) {
  try {
    localStorage.setItem(key, profile);
  } catch {
    /* Session control still works. */
  }
}
