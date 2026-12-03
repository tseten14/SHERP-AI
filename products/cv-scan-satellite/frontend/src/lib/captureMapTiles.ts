/** Composite the same raster tiles Leaflet is showing, without map controls or overlays. */
export function captureMapTiles(viewport: HTMLElement, layer: HTMLElement) {
  const rect = viewport.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1)
    throw new Error("The map is not visible.");

  const scale = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(rect.width * scale);
  canvas.height = Math.round(rect.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Map capture is unavailable in this browser.");
  context.scale(canvas.width / rect.width, canvas.height / rect.height);

  for (const tile of layer.querySelectorAll<HTMLImageElement>(
    "img.leaflet-tile-loaded",
  )) {
    const image = tile.getBoundingClientRect();
    if (
      !tile.complete ||
      !tile.naturalWidth ||
      image.right <= rect.left ||
      image.left >= rect.right ||
      image.bottom <= rect.top ||
      image.top >= rect.bottom
    )
      continue;
    context.drawImage(
      tile,
      image.left - rect.left,
      image.top - rect.top,
      image.width,
      image.height,
    );
  }

  // Sample coverage cheaply at reduced resolution so a partially loaded view
  // cannot produce a misleading empty detection result.
  const coverage = document.createElement("canvas");
  coverage.width = coverage.height = 32;
  const sample = coverage.getContext("2d");
  if (!sample) throw new Error("Map capture is unavailable in this browser.");
  sample.drawImage(canvas, 0, 0, 32, 32);
  const pixels = sample.getImageData(0, 0, 32, 32).data;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] < 225)
      throw new Error(
        "Map imagery is still loading. Try again when the map is filled.",
      );
  }
  return canvas;
}
