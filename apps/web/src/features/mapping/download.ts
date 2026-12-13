/** Trigger a local download without sending map geometry to another service. */
export function downloadGeoJson(filename: string, payload: unknown) {
  downloadJson(filename, payload, "application/geo+json");
}

export function downloadJson(
  filename: string,
  payload: unknown,
  type = "application/json",
) {
  const file = new Blob([JSON.stringify(payload, null, 2)], {
    type,
  });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
