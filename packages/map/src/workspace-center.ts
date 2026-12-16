/**
 * Receive a center from the embedding SherpAI window. A separately hosted
 * tool must supply the exact host origin. Call the returned cleanup function
 * when its map unmounts to avoid dispatching to a stale map instance.
 */
export function listenForWorkspaceCenter(
  apply: (lat: number, lon: number) => void,
  allowedOrigin?: string,
) {
  function receive(event: MessageEvent) {
    if (window.parent === window || event.source !== window.parent) return;
    if (
      event.origin !== window.location.origin &&
      (!allowedOrigin || event.origin !== allowedOrigin)
    )
      return;
    if (
      event.data?.type !== "sherpai:map-center" ||
      !Array.isArray(event.data.center)
    )
      return;
    // Messages follow GeoJSON order. The receiving map callback takes latitude first.
    const [lon, lat] = event.data.center;
    if (
      event.data.center.length !== 2 ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon)
    )
      return;
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) apply(lat, lon);
  }
  window.addEventListener("message", receive);
  return () => window.removeEventListener("message", receive);
}
