/** Keep normal graphics when the browser hides the renderer name. */
export function isSoftwareRenderer(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const device = gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  return /swiftshader|llvmpipe|software rasterizer/i.test(String(device));
}
