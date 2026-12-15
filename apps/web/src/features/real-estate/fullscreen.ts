// A map or tour can sit on top of an existing website fullscreen session.
// Only pop the current surface, so the browser restores the previous one.
export async function toggleSurfaceFullscreen(surface: Element | null) {
  if (!surface || !document.fullscreenEnabled)
    throw Error("Fullscreen unavailable");
  if (document.fullscreenElement === surface) await document.exitFullscreen();
  else await surface.requestFullscreen();
}
