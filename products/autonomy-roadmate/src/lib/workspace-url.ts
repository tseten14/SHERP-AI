/** A mounted auth callback must return to the same Roadmate instance. */
export function workspaceUrl(page = "") {
  const url = new URL(import.meta.env.BASE_URL + page, window.location.origin);
  if (!page && import.meta.env.BASE_URL === "/local-tools/autonomy-roadmate/")
    url.searchParams.set("return", "workspace");
  return url.href;
}
