export async function geoVideoReady(origin) {
  try {
    // A TCP listener or HTML page alone could be a different local service.
    const response = await fetch(new URL("/capabilities", origin), {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return false;
    }
    const capabilities = await response.json();
    return (
      typeof capabilities?.["open-source"]?.available === "boolean" &&
      typeof capabilities?.geovision?.available === "boolean" &&
      typeof capabilities?.yolo?.available === "boolean" &&
      typeof capabilities?.sam3?.available === "boolean" &&
      typeof capabilities?.["sam3.1"]?.available === "boolean"
    );
  } catch {
    return false;
  }
}
